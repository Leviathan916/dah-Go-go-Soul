import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, pointToGtp, gtpToPoint, type Evaluation, type Move } from '../src/index';

const size19 = { w: 19, h: 19 };
const mv = (color: 'B' | 'W', gtp: string): Move => ({ color, point: gtpToPoint(gtp, size19) ?? null });
const meta = (visits: number, isFinal: boolean): Evaluation['metadata'] => ({
  perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction',
  rules: 'chinese', komi: 7.5, isFinal, visits, analyzedAt: 0,
});
const ev = (visits: number, winrate = 0.5, isFinal = true): Evaluation => ({
  turn: 0, toPlay: 'B', visits, winrate, scoreLead: 0, candidates: [], isFinal, size: size19, metadata: meta(visits, isFinal),
});

test('play creates nodes, reuses identical children, creates variations', () => {
  const g = Game.create();
  const a = g.play(gtpToPoint('Q16', size19)!);
  assert.ok(a.ok && a.created);
  g.play(gtpToPoint('D4', size19)!);
  g.goToStart();
  g.next();
  const b = g.play(gtpToPoint('D16', size19)!); // W 在 Q16 之后的另一变化
  assert.ok(b.ok && b.created);
  assert.equal(g.getSnapshot().variations.length, 0);
  g.prev();
  assert.equal(g.getSnapshot().variations.length, 2);
  const again = g.play(gtpToPoint('D4', size19)!);
  assert.ok(again.ok && !again.created, 'same move re-selects existing node');
  const bad = g.play(gtpToPoint('Q16', size19)!);
  assert.ok(!bad.ok && bad.reason === 'occupied');
});

test('handicap game: black stones pre-placed, white to move, komi default', () => {
  const g = Game.create({ handicap: 3 });
  const s = g.getSnapshot();
  assert.equal(s.nextPlayer, 'W');
  assert.equal(s.board.flat().filter((x) => x === 'B').length, 3);
  assert.equal(g.info.komi, 0.5);
  const spec = g.exportPosition();
  assert.equal(spec.initialStones.length, 3);
  assert.equal(spec.initialPlayer, 'W');
});

test('snapshot is referentially stable until something changes', () => {
  const g = Game.create();
  const s1 = g.getSnapshot();
  assert.equal(g.getSnapshot(), s1);
  let calls = 0;
  const off = g.subscribe(() => calls++);
  g.play({ x: 3, y: 3 });
  assert.equal(calls, 1);
  assert.notEqual(g.getSnapshot(), s1);
  assert.equal(g.getSnapshot().moveNumber, 1);
  assert.deepEqual(g.getSnapshot().lastMove, { color: 'B', point: { x: 3, y: 3 } });
  assert.equal(g.getSnapshot().moveOrder[3]![3], 1);
  off();
  g.play({ x: 4, y: 4 });
  assert.equal(calls, 1);
});

test('goToMove follows the current line and clamps', () => {
  const g = Game.fromSgf('(;SZ[19];B[pd];W[dd];B[pp];W[dp])');
  g.goToStart();
  assert.equal(g.goToMove(3).move!.color, 'B');
  assert.equal(g.getSnapshot().moveNumber, 3);
  assert.equal(g.getSnapshot().line.length, 5); // 曲线数据包含“未来”手数
  g.goToMove(99);
  assert.equal(g.getSnapshot().moveNumber, 4);
  g.goToMove(0);
  assert.equal(g.getSnapshot().currentId, g.root.id);
});

test('addBranch: atomic, reuses shared prefix, rejects illegal moves without side effects', () => {
  const g = Game.fromSgf('(;SZ[19];B[pd];W[dd];B[pp])');
  const afterB1 = g.lineThrough()[1]!; // 黑 pd(=Q16) 之后

  const ok = g.addBranch(afterB1.id, [mv('W', 'D4'), mv('B', 'Q4')], { comment: 'AI 变化图' });
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.nodes.length, 2);
    assert.equal(ok.reused, 0);
    assert.equal(ok.first.comment, 'AI 变化图');
    assert.equal(g.current.id, ok.last.id);
  }
  assert.equal(afterB1.children.length, 2);

  const reuse = g.addBranch(afterB1.id, [mv('W', 'D4'), mv('B', 'Q4'), mv('W', 'C3')]);
  assert.ok(reuse.ok && reuse.reused === 2 && reuse.nodes.length === 3);

  // 第二手 Q16 已有棋子：整体失败，且第一手 C16 也不会残留
  const bad = g.addBranch(afterB1.id, [mv('W', 'C16'), mv('B', 'Q16')]);
  assert.ok(!bad.ok && bad.index === 1 && bad.reason === 'occupied');
  assert.equal(afterB1.children.length, 2);

  assert.ok(!g.addBranch('nope', [mv('B', 'D4')]).ok);
  assert.ok(!g.addBranch(afterB1.id, []).ok);
});

test('deleteNode / promoteVariation / evalCache cleanup', () => {
  const g = Game.fromSgf('(;SZ[19];B[pd](;W[dd])(;W[dp]))');
  const b = g.root.children[0]!;
  const [w1, w2] = b.children;
  g.evalCache.set(w2!.id, ev(100));
  g.selectNode(w2!.id);
  assert.ok(g.promoteVariation(w2!.id));
  assert.equal(b.children[0], w2);
  assert.ok(g.deleteNode(w2!.id));
  assert.equal(g.current.id, b.id, 'cursor moves to parent when its node is deleted');
  assert.equal(g.evalCache.has(w2!.id), false);
  assert.equal(g.deleteNode(g.root.id), false);
  assert.equal(b.children[0], w1);
});

test('exportPosition: moves, passes, nodeIds alignment, mid-game setup restarts the spec', () => {
  const g = Game.fromSgf('(;SZ[19]KM[6.5]RU[Japanese];B[pd];W[];B[dp])');
  const spec = g.exportLine();
  assert.equal(spec.moves.length, 3);
  assert.equal(spec.nodeIds.length, 4);
  assert.equal(spec.nodeIds[0], g.root.id);
  assert.equal(pointToGtp(spec.moves[2]!.point, size19), 'D4');
  assert.equal(spec.moves[1]!.point, null);
  assert.equal(spec.rules, 'Japanese');

  const h = Game.fromSgf('(;SZ[19];B[pd];W[dd];AB[pp]PL[W];W[dp])');
  const hs = h.exportLine();
  assert.equal(hs.moves.length, 1, 'only moves after the last setup node');
  assert.equal(hs.initialStones.length, 3, 'earlier moves are folded into initialStones');
  assert.equal(hs.initialPlayer, 'W');
});

test('evaluation cache: higher visits win, partial never overwrites final, notifies game', () => {
  const g = Game.create();
  let n = 0; g.subscribe(() => n++);
  assert.ok(g.evalCache.set(g.root.id, ev(50)));
  assert.equal(g.evalCache.set(g.root.id, ev(20)), false);
  assert.equal(g.evalCache.set(g.root.id, ev(500, 0.4, false)), false, 'partial result must not replace a final one');
  assert.ok(g.evalCache.set(g.root.id, ev(800, 0.7)));
  assert.equal(g.getSnapshot().evaluation!.winrate, 0.7);
  assert.equal(n, 2);
  g.setInfo({ komi: 6.5 });
  assert.equal(g.evalCache.size, 0, 'komi change invalidates cache');
});

test('loadSgf: in-place replace keeps identity, notifies, never reuses ids, failure is atomic', () => {
  const g = Game.fromSgf('(;SZ[19]PB[旧];B[pd];W[dd])');
  const oldIds = g.lineThrough().map((n) => n.id);
  g.evalCache.set(oldIds[1]!, ev(10));
  g.goToEnd();
  let calls = 0; g.subscribe(() => calls++);
  g.loadSgf('(;SZ[9]KM[5.5]PB[新];B[ee];W[cc];B[gg])');
  assert.ok(calls >= 1);
  const s = g.getSnapshot();
  assert.deepEqual([s.size, s.info.playerBlack, s.info.komi, s.moveNumber, s.currentId], [{ w: 9, h: 9 }, '新', 5.5, 0, g.root.id]);
  assert.equal(g.lineThrough().length, 4);
  assert.ok(g.lineThrough().every((n) => !oldIds.includes(n.id)));
  assert.equal(g.getNode(oldIds[1]!), undefined);
  assert.equal(g.evalCache.size, 0);
  assert.equal(s.tree.children.length, 1, 'tree view is rebuilt');
  assert.throws(() => g.loadSgf('(;C[unterminated'));
  assert.equal(g.info.playerBlack, '新');
  const r = g.play({ x: 4, y: 4 }); // 9 路天元：正是载入棋谱的第一手，应复用已有节点
  assert.ok(r.ok && !r.created);
});

test('analysisRevision: bumps only on analysis-affecting edits', () => {
  const g = Game.create();
  const r0 = g.analysisRevision;

  const played = g.play(gtpToPoint('Q16', size19)!);
  assert.equal(played.ok, true);
  assert.equal(g.analysisRevision, r0 + 1, 'a new move changes analysable positions');

  const afterPlay = g.analysisRevision;
  g.goToStart();
  g.next();
  g.selectNode(g.current.id);
  assert.equal(g.analysisRevision, afterPlay, 'navigation must not bump the revision');

  g.evalCache.set(g.root.id, ev(10));
  g.setComment(g.root.id, 'note');
  g.setMarkers(g.root.id, []);
  assert.equal(g.analysisRevision, afterPlay, 'cache writes and comments do not bump the revision');

  g.goToStart();
  const beforeReuse = g.analysisRevision;
  g.play(gtpToPoint('Q16', size19)!);
  assert.equal(g.analysisRevision, beforeReuse, 'reusing an existing child is navigation, not an edit');

  g.setInfo({ playerBlack: '甲' });
  assert.equal(g.analysisRevision, beforeReuse, 'non-analysis info edits do not bump the revision');

  g.evalCache.set(g.root.id, ev(10));
  g.setInfo({ komi: 8.5 });
  assert.equal(g.analysisRevision, beforeReuse + 1, 'komi changes bump the revision');
  assert.equal(g.evalCache.size, 0, 'komi changes drop stale evaluations');

  g.evalCache.set(g.root.id, ev(10));
  g.setInfo({ rules: 'japanese' });
  assert.equal(g.analysisRevision, beforeReuse + 2, 'rules changes bump the revision');
  assert.equal(g.evalCache.size, 0);

  const beforeSetup = g.analysisRevision;
  g.setSetup(g.root.id, { B: [{ x: 3, y: 3 }], W: [], E: [] });
  assert.equal(g.analysisRevision, beforeSetup + 1, 'setup stones change the analysable position');
  assert.equal(g.evalCache.size, 0);
});

test('analysisRevision: SGF reload bumps it; the cache is cleared', () => {
  const g = Game.fromSgf('(;GM[1]SZ[19]KM[7.5];B[pd])');
  g.goToEnd();
  g.evalCache.set(g.current.id, ev(10));
  const before = g.analysisRevision;
  g.loadSgf('(;GM[1]SZ[9]KM[5.5];B[cc])');
  assert.equal(g.analysisRevision, before + 1);
  assert.equal(g.evalCache.size, 0);
  assert.deepEqual(g.info.size, { w: 9, h: 9 });
});

test('EvalCache.setIf refuses writes when the guard fails', () => {
  const g = Game.create();
  let valid = false;
  assert.equal(g.evalCache.setIf(g.root.id, ev(10), () => valid), false);
  assert.equal(g.evalCache.has(g.root.id), false);
  valid = true;
  assert.equal(g.evalCache.setIf(g.root.id, ev(10), () => valid), true);
  assert.equal(g.evalCache.has(g.root.id), true);
});


test('setName renames a branch and survives SGF round-trip', () => {
  const g = Game.create({ size: { w: 9, h: 9 } });
  g.play({ x: 2, y: 2 });
  g.goToStart();
  g.play({ x: 6, y: 6 });
  g.goToStart();
  const branch = g.getSnapshot().variations.find((v) => v.move?.point?.x === 2)!;
  assert.ok(branch);
  g.setName(branch.id, '主变化 A');
  assert.equal(g.getSnapshot().variations.find((v) => v.id === branch.id)?.name, '主变化 A');
  assert.equal(g.getSnapshot().tree.children.find((c) => c.id === branch.id)?.name, '主变化 A');

  const sgf = g.toSgf();
  assert.ok(sgf.includes('N[主变化 A]'), sgf);
  const reloaded = Game.fromSgf(sgf);
  const reloadedBranch = reloaded.getSnapshot().variations.find((v) => v.move?.point?.x === 2)!;
  assert.equal(reloadedBranch.name, '主变化 A');
});

test('Chinese 2002: two consecutive passes are not blocked by superko', () => {
  const g = Game.create({ size: { w: 9, h: 9 }, rules: 'chinese', komi: 7.5 });
  assert.ok(g.play(null).ok);
  assert.ok(g.play(null).ok);
});

test('Chinese 2002 defaults: new game and SGF without KM use 7.5', () => {
  const g = Game.create();
  assert.equal(g.info.rules, 'chinese');
  assert.equal(g.info.komi, 7.5);
  const s = Game.fromSgf('(;GM[1]FF[4]SZ[19]RU[chinese];B[pd])');
  assert.equal(s.info.komi, 7.5);
  const j = Game.fromSgf('(;GM[1]FF[4]SZ[19]RU[japanese];B[pd])');
  assert.equal(j.info.komi, 6.5);
});
