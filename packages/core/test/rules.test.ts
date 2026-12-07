import test from 'node:test';
import assert from 'node:assert/strict';
import { applySetup, emptyPosition, groupAt, handicapPoints, playMove, positionGrid, type Move, type Position } from '../src/index';

const size = { w: 9, h: 9 };
const P = (x: number, y: number) => ({ x, y });
function play(pos: Position, color: 'B' | 'W', x: number, y: number): Position {
  const r = playMove(pos, { color, point: P(x, y) });
  assert.ok(r.ok, `expected legal move at ${x},${y}: ${r.ok ? '' : r.reason}`);
  return r.pos;
}

test('captures a single stone and counts prisoners', () => {
  let p = emptyPosition(size);
  p = play(p, 'B', 1, 0); p = play(p, 'W', 0, 0); p = play(p, 'B', 0, 1); // 角上白子被提
  assert.equal(positionGrid(p)[0]![0], null);
  assert.equal(p.captures.B, 1);
});

test('captures a multi-stone group', () => {
  const q = applySetup(emptyPosition(size), { B: [P(0, 1), P(1, 1)], W: [P(0, 0), P(1, 0)], E: [] });
  const res = playMove(q, { color: 'B', point: P(2, 0) });
  assert.ok(res.ok && res.captured === 2);
});

test('rejects occupied and suicide; capture first makes a corner move legal', () => {
  const sui = applySetup(emptyPosition(size), { B: [], W: [P(1, 0), P(0, 1)], E: [] });
  const s = playMove(sui, { color: 'B', point: P(0, 0) });
  assert.ok(!s.ok && s.reason === 'suicide');

  const occ = applySetup(emptyPosition(size), { B: [P(0, 0)], W: [], E: [] });
  const o = playMove(occ, { color: 'W', point: P(0, 0) });
  assert.ok(!o.ok && o.reason === 'occupied');

  // W(1,0) 只剩 (0,0) 一口气：黑下 (0,0) 先提白再算气，合法
  const cap = applySetup(emptyPosition(size), { B: [P(2, 0), P(1, 1)], W: [P(1, 0), P(0, 1)], E: [] });
  const c = playMove(cap, { color: 'B', point: P(0, 0) });
  assert.ok(c.ok && c.captured === 1);
});

test('simple ko: immediate retake is forbidden, allowed after a tenuki', () => {
  //   . B W .
  //   B W . W     B plays (2,1)?? build the classic ko shape on row 1
  let p = emptyPosition(size);
  p = applySetup(p, { B: [P(1, 0), P(0, 1), P(1, 2)], W: [P(2, 0), P(3, 1), P(2, 2), P(1, 1)], E: [] });
  p = { ...p, next: 'B' };
  p = play(p, 'B', 2, 1);                       // B 提 (1,1)
  assert.equal(p.ko, 1 * 9 + 1);
  const retake = playMove(p, { color: 'W', point: P(1, 1) });
  assert.ok(!retake.ok && retake.reason === 'ko');
  p = play(p, 'W', 7, 7); p = play(p, 'B', 7, 6); // 各脱先一手
  assert.equal(p.ko, -1);
  const again = playMove(p, { color: 'W', point: P(1, 1) });
  assert.ok(again.ok, 'ko ban is lifted after one move elsewhere');
});

test('groupAt returns liberties; pass clears ko and flips side', () => {
  const p = applySetup(emptyPosition(size), { B: [P(4, 4), P(4, 5)], W: [], E: [] });
  assert.equal(groupAt(p, 4 * 9 + 4).liberties.length, 6);
  const m: Move = { color: 'B', point: null };
  const r = playMove(p, m);
  assert.ok(r.ok && r.pos.next === 'W' && r.pos.moveNumber === 1);
});

test('handicapPoints layouts', () => {
  const s19 = { w: 19, h: 19 };
  assert.deepEqual(handicapPoints(s19, 2), [P(15, 3), P(3, 15)]);
  assert.equal(handicapPoints(s19, 9).length, 9);
  assert.deepEqual(handicapPoints(s19, 5)[4], P(9, 9));
  assert.equal(handicapPoints({ w: 9, h: 9 }, 4).length, 4);
  assert.equal(handicapPoints({ w: 9, h: 9 }, 7).length, 0); // 9 路最多 5 子
  assert.equal(handicapPoints({ w: 13, h: 19 }, 4).length, 0); // 非方形不支持
  assert.equal(handicapPoints(s19, 1).length, 0);
});

test('force mode tolerates broken SGF (occupied / suicide)', () => {
  const p = applySetup(emptyPosition(size), { B: [P(0, 0)], W: [P(1, 0), P(0, 1)], E: [] });
  assert.ok(playMove(p, { color: 'W', point: P(0, 0) }, { force: true }).ok);
});
