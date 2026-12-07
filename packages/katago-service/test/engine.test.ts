import test from 'node:test';
import assert from 'node:assert/strict';
import { KataGoEngine, KataGoError, type ReportAs } from '../src/index';
import { MOCK, alive, close, mkEngine, spec, tmpFlag, until } from './helpers';
import { validateEvaluation } from '@dsh-go/go-core';

const code = (e: unknown) => (e instanceof KataGoError ? e.code : String(e));

test('lifecycle: start → health → analyze (Black perspective) → stop leaves no orphan', async () => {
  const e = mkEngine();
  await e.start();
  assert.equal(e.state, 'ready');
  const pid = e.pid!;
  assert.ok(alive(pid));
  const h = await e.health();
  assert.match(h.version, /mock/);

  const ev = await e.analyze(spec(10), { maxVisits: 100, includeOwnership: true });
  assert.equal(ev.turn, 10);
  assert.equal(ev.toPlay, 'B');
  assert.equal(ev.visits, 100);
  assert.equal(ev.scoreLead, -6, 'mock: black blundered at move 9');
  assert.ok(ev.winrate < 0.5);
  assert.equal(ev.ownership!.length, 361);
  assert.ok(ev.candidates.length >= 3 && ev.candidates[0]!.order === 0 && ev.candidates[0]!.pv.length >= 2);
  assert.ok(ev.candidates[0]!.visits >= ev.candidates[1]!.visits);

  await e.stop();
  assert.equal(e.state, 'stopped');
  assert.equal(alive(pid), false, 'child process is gone');
  await assert.rejects(e.analyze(spec(1)), (x) => code(x) === 'ENGINE_NOT_READY');
});

test('every reportAs mode normalises to the same Black-perspective numbers', async () => {
  const results: Awaited<ReturnType<KataGoEngine['analyze']>>[][] = [];
  for (const reportAs of ['BLACK', 'WHITE', 'SIDETOMOVE'] as ReportAs[]) {
    const e = mkEngine({ reportAs });
    await e.start();
    results.push(await Promise.all([10, 11, 25].map((n) => e.analyze(spec(n), { maxVisits: 10, includeOwnership: true }))));
    await e.stop();
  }
  for (let i = 0; i < 3; i++) {
    const [a, b, c] = [results[0]![i]!, results[1]![i]!, results[2]![i]!];
    for (const o of [b, c]) {
      assert.ok(close(a.winrate, o.winrate) && close(a.scoreLead, o.scoreLead), `turn ${a.turn} root`);
      assert.ok(close(a.ownership![0]!, o.ownership![0]!));
      assert.ok(a.candidates.every((cd, k) => close(cd.winrate, o.candidates[k]!.winrate) && close(cd.scoreLead, o.candidates[k]!.scoreLead)));
    }
  }
});

test('analyzeTurns: one query, ordered results, progress callbacks', async () => {
  const e = mkEngine();
  await e.start();
  let calls = 0, lastDone = 0;
  const turns = Array.from({ length: 31 }, (_, i) => i);
  const evs = await e.analyzeTurns(spec(30), turns, { maxVisits: 20, onTurn: (_t, _ev, done, total) => { calls++; lastDone = done; assert.equal(total, 31); } });
  assert.equal(evs.length, 31);
  assert.deepEqual(evs.map((x) => x.turn), turns);
  assert.equal(calls, 31);
  assert.equal(lastDone, 31);
  assert.equal(e.stats.sent, 1);
  assert.equal(evs[8]!.scoreLead, 1.5);
  assert.equal(evs[9]!.scoreLead, -6);
  assert.equal(evs[20]!.scoreLead, 0);
  assert.deepEqual(await e.analyzeTurns(spec(2), []), []);
  await e.stop();
});

test('cancel: AbortSignal terminates the query and the engine stays usable', async () => {
  const e = mkEngine();
  await e.start();
  const ac = new AbortController();
  const p = e.analyze(spec(5), { maxVisits: 4000, signal: ac.signal });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(e.queue.inFlight, 1);
  ac.abort();
  await assert.rejects(p, (x) => code(x) === 'CANCELLED');
  assert.equal(e.queue.inFlight, 0);
  const pre = new AbortController(); pre.abort();
  await assert.rejects(e.analyze(spec(5), { signal: pre.signal }), (x) => code(x) === 'CANCELLED');
  assert.equal((await e.analyze(spec(5), { maxVisits: 10 })).turn, 5);
  await e.stop();
});

test('lane: latest request wins while scrubbing; debounce keeps superseded queries off the engine', async () => {
  const e = mkEngine();
  await e.start();
  const rs = await Promise.allSettled([1, 2, 3, 4, 5].map((n) => e.analyze(spec(n), { lane: 'live', maxVisits: 2000 })));
  assert.deepEqual(rs.map((r) => r.status), ['rejected', 'rejected', 'rejected', 'rejected', 'fulfilled']);
  assert.ok(rs.slice(0, 4).every((r) => r.status === 'rejected' && code(r.reason) === 'SUPERSEDED'));
  assert.equal((rs[4] as PromiseFulfilledResult<{ turn: number }>).value.turn, 5);

  const before = e.stats.sent;
  const ds = await Promise.allSettled([6, 7, 8].map((n) => e.analyze(spec(n), { lane: 'deb', debounceMs: 40, maxVisits: 10 })));
  assert.deepEqual(ds.map((r) => r.status), ['rejected', 'rejected', 'fulfilled']);
  assert.equal(e.stats.sent - before, 1, 'only the last debounced query reached KataGo');
  await e.stop();
});

test('priority: higher priority jumps the local queue (maxInFlight=1)', async () => {
  const e = mkEngine({ maxInFlight: 1 });
  await e.start();
  const order: string[] = [];
  const run = (tag: string, priority: number, visits: number) => e.analyze(spec(3), { priority, maxVisits: visits }).then(() => { order.push(tag); });
  await Promise.all([run('A', 0, 2000), run('B', 0, 10), run('C', 5, 10)]);
  assert.deepEqual(order, ['A', 'C', 'B']);
  await e.stop();
});

test('partial results stream with isFinal=false, final result is isFinal=true', async () => {
  const e = mkEngine();
  await e.start();
  const partials: boolean[] = [];
  const ev = await e.analyze(spec(4), { maxVisits: 400, reportDuringSearchEvery: 0.1, onPartial: (p) => partials.push(p.isFinal) });
  assert.ok(partials.length >= 1 && partials.every((f) => f === false));
  assert.equal(ev.isFinal, true);
  await e.stop();
});

test('query timeout cancels just that query', async () => {
  const e = mkEngine();
  await e.start();
  await assert.rejects(e.analyze(spec(3), { maxVisits: 40000, timeoutMs: 50 }), (x) => code(x) === 'TIMEOUT');
  assert.equal((await e.analyze(spec(3), { maxVisits: 5 })).turn, 3);
  await e.stop();
});

test('engine-reported query errors reject only that query; engine stays healthy', async () => {
  const e = mkEngine();
  await e.start();
  const dup = spec(2);
  dup.moves[1] = { color: 'W', point: dup.moves[0]!.point }; // 同一点下两次
  await assert.rejects(e.analyze(dup), (x) => code(x) === 'QUERY_ERROR' && /Illegal move 2/.test((x as Error).message));
  assert.equal(e.state, 'ready');
  assert.equal((await e.analyze(spec(2), { maxVisits: 5 })).turn, 2);
  await e.stop();
});

test('malformed engine response → PROTOCOL error for that query, engine survives', async () => {
  const e = mkEngine({}, { MOCK_PARTIAL_BAD: '1' });
  await e.start();
  await assert.rejects(e.analyze(spec(2), { maxVisits: 5 }), (x) => code(x) === 'PROTOCOL');
  assert.equal(e.state, 'ready');
  await e.stop();
});

test('crash: process dies mid-query → auto restart, in-flight query is retried and succeeds', async () => {
  const e = mkEngine({}, { MOCK_CRASH_ONCE_FILE: tmpFlag('crash') });
  const logs: string[] = [];
  e.on('log', (_l, m) => logs.push(m));
  await e.start();
  const pid = e.pid!;
  const ev = await e.analyze(spec(6), { maxVisits: 20 });
  assert.equal(ev.turn, 6);
  assert.equal(e.stats.restarts, 1);
  assert.equal(e.state, 'ready');
  assert.notEqual(e.pid, pid);
  assert.ok(logs.some((l) => /意外退出/.test(l)));
  await e.stop();
});

test('crash loop: query fails with ENGINE_CRASHED after maxAttempts; no endless restarts', async () => {
  const e = mkEngine({ maxRestarts: 2 }, { MOCK_CRASH_ALWAYS: '1' });
  await e.start();
  await assert.rejects(e.analyze(spec(3)), (x) => code(x) === 'ENGINE_CRASHED');
  await e.stop();
  assert.ok(e.stats.restarts <= 2);
});

test('hung engine: health checks fail twice → killed and restarted automatically', async () => {
  const e = mkEngine({ healthCheckIntervalMs: 80, healthTimeoutMs: 60 }, { MOCK_HANG_ONCE_FILE: tmpFlag('hang') });
  await e.start();
  const pid = e.pid!;
  await until(() => e.stats.restarts >= 1 && e.state === 'ready', 5000);
  assert.equal(alive(pid), false, 'hung process was killed');
  assert.match((await e.health()).version, /mock/);
  await e.stop();
});

test('start failures: missing executable, early exit, startup timeout', async () => {
  const missing = new KataGoEngine({ executable: '/definitely/not/katago', modelPath: 'm', configPath: 'c' });
  await assert.rejects(missing.start(), (x) => code(x) === 'START_FAILED');
  assert.equal(missing.state, 'failed');

  const early = mkEngine({ executable: process.execPath, prefixArgs: ['-e', 'process.exit(3)'] });
  await assert.rejects(early.start(), (x) => code(x) === 'START_FAILED' && /code=3/.test((x as Error).message));

  const slow = mkEngine({ startupTimeoutMs: 300 }, { MOCK_START_DELAY_MS: '5000' });
  await assert.rejects(slow.start(), (x) => code(x) === 'START_FAILED' && /未在 300ms/.test((x as Error).message));
  await slow.stop();
  await assert.rejects(missing.analyze(spec(1)), (x) => code(x) === 'ENGINE_NOT_READY');
});

test('stop() rejects queued and in-flight queries with STOPPED', async () => {
  const e = mkEngine({ maxInFlight: 1 });
  await e.start();
  const a = e.analyze(spec(2), { maxVisits: 20000 });
  const b = e.analyze(spec(3), { maxVisits: 20000 });
  await new Promise((r) => setTimeout(r, 20));
  const stopped = e.stop();
  await assert.rejects(a, (x) => code(x) === 'STOPPED');
  await assert.rejects(b, (x) => code(x) === 'STOPPED');
  await stopped;
});

test('queries submitted before ready are queued and sent once the engine is up', async () => {
  const e = mkEngine({}, { MOCK_START_DELAY_MS: '150' });
  const started = e.start();
  const early = e.analyze(spec(4), { maxVisits: 10 });
  await started;
  assert.equal((await early).turn, 4);
  await e.stop();
  void MOCK;
});


test('evaluations carry the metadata contract and pass runtime validation', async () => {
  const engine = mkEngine();
  await engine.start();
  try {
    const ev = await engine.analyze(spec(2));
    assert.equal(ev.metadata.perspective, 'BLACK');
    assert.equal(ev.metadata.scoreUnit, 'points');
    assert.equal(ev.metadata.winrateUnit, 'fraction');
    assert.equal(ev.metadata.rules, 'chinese');
    assert.equal(ev.metadata.komi, 7.5);
    assert.equal(ev.metadata.engineVersion, '1.15.3-mock');
    assert.equal(ev.metadata.modelId, 'model.bin.gz');
    assert.equal(ev.metadata.isFinal, ev.isFinal);
    assert.equal(ev.metadata.visits, ev.visits);
    validateEvaluation(ev, { boardSize: ev.size });
  } finally {
    await engine.stop();
  }
});

test('stop during startup: queued queries reject, state ends stopped, late readiness cannot revive it', async () => {
  const engine = mkEngine({ startupTimeoutMs: 5_000, gracefulStopMs: 2_000 }, { MOCK_START_DELAY_MS: '400' });
  const starting = engine.start();
  const startAssertion = assert.rejects(starting, (e: unknown) => e instanceof KataGoError && (e.code === 'STOPPED' || e.code === 'START_FAILED'));
  await until(() => engine.state === 'starting');
  const queued = engine.analyze(spec(1));
  const queuedAssertion = assert.rejects(queued, (e: unknown) => e instanceof KataGoError && e.code === 'STOPPED');

  await engine.stop();
  await startAssertion;
  await queuedAssertion;
  assert.equal(engine.state, 'stopped');

  await new Promise((resolve) => setTimeout(resolve, 500)); // 原启动延迟窗口
  assert.equal(engine.state, 'stopped', 'late readiness/exit must not move the engine out of stopped');
  assert.equal(engine.pid, undefined);
  await assert.rejects(engine.analyze(spec(1)), (e: unknown) => e instanceof KataGoError && e.code === 'ENGINE_NOT_READY');
});

test('health-timeout failure racing a manual stop ends stopped without auto restart', async () => {
  const hang = tmpFlag('hang-stop');
  const states: string[] = [];
  const engine = mkEngine({ healthCheckIntervalMs: 15, healthTimeoutMs: 5 }, { MOCK_HANG_ONCE_FILE: hang });
  engine.on('state', (s) => states.push(s));

  await engine.start();
  await new Promise((resolve) => setTimeout(resolve, 22)); // 让第一次健康检查超时
  await engine.stop();
  assert.equal(engine.state, 'stopped');

  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(engine.state, 'stopped', 'after stop, health failures must not trigger a restart');
  assert.equal(engine.stats.restarts, 0);
  assert.equal(states.includes('restarting'), false);
});
