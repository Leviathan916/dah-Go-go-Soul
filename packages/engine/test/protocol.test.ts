import test from 'node:test';
import assert from 'node:assert/strict';
import { KataGoError, LineSplitter, buildArgs, buildQuery, normalizeAnalysis, parseLine, resolveConfig, validateConfig } from '../src/index';
import { spec } from './helpers';

test('buildQuery: GTP coords (no I), pass, initialStones, analyzeTurns, optional fields omitted', () => {
  const s = spec(3, { initialStones: [{ color: 'B', point: { x: 8, y: 0 } }], initialPlayer: 'W' });
  s.moves[1] = { color: 'W', point: null };
  const q = buildQuery('q1', s, [0, 3], { maxVisits: 50, includeOwnership: true });
  assert.deepEqual(q.initialStones, [['B', 'J19']]);
  assert.deepEqual((q.moves as unknown[][])[1], ['W', 'pass']);
  assert.deepEqual(q.analyzeTurns, [0, 3]);
  assert.equal(q.rules, 'chinese');
  assert.equal(q.boardXSize, 19);
  assert.equal(q.maxVisits, 50);
  assert.equal('priority' in q, false);
  assert.throws(() => buildQuery('q', s, [4], {}), KataGoError);
  assert.throws(() => buildQuery('q', s, [1, 1], {}), KataGoError);
});

test('buildArgs forces reportAnalysisWinratesAs and keeps wrappers first', () => {
  const a = buildArgs(resolveConfig({ modelPath: 'm.gz', configPath: 'a.cfg', prefixArgs: ['--wsl'], overrides: { numSearchThreads: 8 } }));
  assert.deepEqual(a.slice(0, 6), ['--wsl', 'analysis', '-config', 'a.cfg', '-model', 'm.gz']);
  assert.match(a[7]!, /numSearchThreads=8,reportAnalysisWinratesAs=BLACK/);
  const forced = buildArgs(resolveConfig({ modelPath: 'm.gz', configPath: 'a.cfg', overrides: { reportAnalysisWinratesAs: 'SIDETOMOVE' } }));
  const forcedOverrides = forced[forced.length - 1]!;
  assert.match(forcedOverrides, /reportAnalysisWinratesAs=BLACK/);
  assert.doesNotMatch(forcedOverrides, /SIDETOMOVE/);
});

const raw = (over: Record<string, unknown> = {}) => ({
  id: 'q', isDuringSearch: false, turnNumber: 1,
  rootInfo: { currentPlayer: 'W', visits: 100, winrate: 0.7, scoreLead: 3 },
  moveInfos: [
    { move: 'D4', visits: 60, winrate: 0.7, scoreLead: 3, order: 0, prior: 0.2, pv: ['D4', 'Q16', 'bad!'] },
    { move: 'pass', visits: 5, winrate: 0.6, scoreLead: 2, order: 1 },
  ],
  ownership: Array.from({ length: 361 }, () => 0.5),
  ...over,
});

test('normalizeAnalysis: SIDETOMOVE with White to play flips to Black perspective', () => {
  const s = spec(1);
  const ev = normalizeAnalysis(raw(), s, 'SIDETOMOVE');
  assert.equal(ev.toPlay, 'W');
  assert.ok(Math.abs(ev.winrate - 0.3) < 1e-9);
  assert.equal(ev.scoreLead, -3);
  assert.equal(ev.ownership![0], -0.5);
  assert.equal(ev.candidates[0]!.gtp, 'D4');
  assert.equal(ev.candidates[0]!.pv.length, 2, 'unparseable PV tail is truncated, valid part kept');
  assert.equal(ev.candidates[1]!.move, null);
  assert.deepEqual(ev.candidates[1]!.pv, [null]);
  assert.equal(normalizeAnalysis(raw(), s, 'BLACK').scoreLead, 3);
  assert.equal(normalizeAnalysis(raw(), s, 'WHITE').scoreLead, -3);
  assert.equal(normalizeAnalysis(raw(), s, 'BLACK', 1).candidates.length, 1);
});

test('normalizeAnalysis: malformed responses throw PROTOCOL, never crash', () => {
  const s = spec(1);
  const bad: Record<string, unknown>[] = [
    raw({ rootInfo: undefined }), raw({ turnNumber: 'x' }), raw({ turnNumber: 9 }), raw({ moveInfos: 3 }),
    raw({ moveInfos: [{ move: 'Z99', visits: 1, winrate: 0.5, scoreLead: 0 }] }),
    raw({ rootInfo: { currentPlayer: 'B', visits: 1, winrate: 'x', scoreLead: 0 } }),
  ];
  for (const b of bad) assert.throws(() => normalizeAnalysis(b, s, 'BLACK'), (e: unknown) => e instanceof KataGoError && e.code === 'PROTOCOL');
  assert.equal(normalizeAnalysis(raw({ ownership: [1, 2] }), s, 'BLACK').ownership, undefined, 'wrong-sized ownership is dropped');
});

test('parseLine classifies messages and tolerates garbage', () => {
  assert.equal(parseLine('{"id":"a","moveInfos":[],"rootInfo":{}}').kind, 'analysis');
  assert.deepEqual(parseLine('{"id":"a","error":"boom","field":"moves"}'), { kind: 'error', id: 'a', message: 'boom', field: 'moves' });
  assert.equal(parseLine('{"warning":"w"}').kind, 'warning');
  assert.equal(parseLine('{"id":"h1","action":"query_version","version":"1"}').kind, 'action');
  assert.equal(parseLine('not json').kind, 'invalid');
  assert.equal(parseLine('[1,2]').kind, 'invalid');
});

test('LineSplitter: chunk boundaries, CRLF, multibyte split across chunks', () => {
  const sp = new LineSplitter();
  assert.deepEqual(sp.push('{"a":1}\n{"b"'), ['{"a":1}']);
  assert.deepEqual(sp.push(':2}\r\n\n'), ['{"b":2}']);
  const bytes = Buffer.from('黑\n');
  assert.deepEqual(sp.push(bytes.subarray(0, 2)), []);
  assert.deepEqual(sp.push(bytes.subarray(2)), ['黑']);
  sp.push('tail');
  assert.deepEqual(sp.flush(), ['tail']);
});

test('resolveConfig keeps optional keys (cwd/env) instead of silently dropping them', () => {
  const c = resolveConfig({ cwd: '/x', env: { A: '1' }, maxInFlight: 7 });
  assert.equal(c.cwd, '/x');
  assert.deepEqual(c.env, { A: '1' });
  assert.equal(c.maxInFlight, 7);
  assert.equal(c.reportAs, 'BLACK');
});


test('normalizeAnalysis: attaches the black-perspective evaluation metadata contract', () => {
  const s = spec(1);
  const ev = normalizeAnalysis(raw(), s, 'SIDETOMOVE', undefined, { engineVersion: '1.18.2', modelId: 'g170.bin.gz', analyzedAt: 123 });
  assert.equal(ev.metadata.perspective, 'BLACK');
  assert.equal(ev.metadata.scoreUnit, 'points');
  assert.equal(ev.metadata.winrateUnit, 'fraction');
  assert.equal(ev.metadata.rules, 'chinese');
  assert.equal(ev.metadata.komi, 7.5);
  assert.equal(ev.metadata.isFinal, ev.isFinal);
  assert.equal(ev.metadata.visits, ev.visits);
  assert.equal(ev.metadata.analyzedAt, 123);
  assert.equal(ev.metadata.engineVersion, '1.18.2');
  assert.equal(ev.metadata.modelId, 'g170.bin.gz');
  const bare = normalizeAnalysis(raw(), s, 'BLACK');
  assert.equal(bare.metadata.engineVersion, undefined, 'unknown engine version must stay absent, not fabricated');
  assert.equal(bare.metadata.modelId, undefined);
  assert.ok(Number.isFinite(bare.metadata.analyzedAt));
});

test('buildQuery: rules are mapped strictly, unsupported names never fall back', () => {
  const s = spec(1);
  assert.equal(buildQuery('q', { ...s, rules: 'Japanese' }, [0], {}).rules, 'japanese');
  assert.throws(
    () => buildQuery('q', { ...s, rules: 'Korean' }, [0], {}),
    (e: unknown) => e instanceof KataGoError && e.code === 'CONFIG' && /无法精确映射|拒绝/.test(e.message),
  );
});

test('validateConfig: unsupported structured rules are reported instead of silently accepted', async () => {
  const bad = await validateConfig(resolveConfig({
    modelPath: 'missing-model', configPath: 'missing.cfg',
    rules: { scoring: 'territory', ko: 'positional', suicide: false, komi: 6.5 },
  }));
  assert.ok(bad.some((p) => p.includes('rules 配置不受支持')), JSON.stringify(bad));

  const good = await validateConfig(resolveConfig({
    rules: { scoring: 'area', ko: 'positional', suicide: false, komi: 6.5 },
  }));
  assert.equal(good.some((p) => p.includes('rules 配置')), false);
});

test('buildQuery: serializes allowMoves and validates constraints', () => {
  const spec = {
    size: { w: 19, h: 19 },
    komi: 7.5,
    rules: 'chinese',
    initialStones: [],
    initialPlayer: 'B' as const,
    moves: [],
    nodeIds: ['root'],
  };
  const q = buildQuery('q-allow', spec, [0], {
    maxVisits: 200,
    allowMoves: [{ player: 'B', moves: [{ x: 3, y: 3 }, null], untilDepth: 1 }],
  });
  assert.deepEqual(q.allowMoves, [{ player: 'B', moves: ['D16', 'pass'], untilDepth: 1 }]);
  const defaultDepth = buildQuery('q-allow2', spec, [0], { allowMoves: [{ player: 'B', moves: [{ x: 3, y: 3 }] }] });
  assert.deepEqual(defaultDepth.allowMoves, [{ player: 'B', moves: ['D16'], untilDepth: 1 }]);

  assert.throws(
    () => buildQuery('q-bad1', spec, [0], { allowMoves: [{ player: 'B', moves: [] }] }),
    /at least one move/,
  );
  assert.throws(
    () => buildQuery('q-bad2', spec, [0], { allowMoves: [{ player: 'B', moves: [{ x: 3, y: 3 }], untilDepth: 0 }] }),
    /invalid allowMoves untilDepth/,
  );
  assert.throws(
    () => buildQuery('q-bad3', spec, [0], { allowMoves: [{ player: 'B', moves: [{ x: 3, y: 3 }] }, { player: 'B', moves: [{ x: 15, y: 3 }] }] }),
    /one entry per player/,
  );
});
