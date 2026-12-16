import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPvPreview, parseGtp, type BoardSize, type Stone, type Simulate } from '../src/pv-preview';

const size: BoardSize = { w: 19, h: 19 };
const empty = (): Stone[][] => Array.from({ length: 19 }, () => Array.from({ length: 19 }, () => null as Stone));

test('alternates colours starting from the side to move; numbers start at 1', () => {
  const r = buildPvPreview(['D4', 'Q16', 'D16'], { size, board: empty(), toPlay: 'W' });
  assert.deepEqual(r.steps.map((s) => [s.index, s.color, s.gtp]), [[1, 'W', 'D4'], [2, 'B', 'Q16'], [3, 'W', 'D16']]);
  assert.equal(r.drawable.length, 3);
  assert.equal(r.uncertain, false);
  assert.deepEqual(r.steps[0]!.point, { x: 3, y: 15 });
});

test('pass takes a number and flips the colour (no colour shift afterwards), draws nothing', () => {
  const r = buildPvPreview(['D4', 'pass', 'Q16'], { size, board: empty(), toPlay: 'B' });
  assert.deepEqual(r.steps.map((s) => [s.kind, s.color]), [['stone', 'B'], ['pass', 'W'], ['stone', 'B']]);
  assert.equal(r.drawable.length, 2);
  assert.equal(parseGtp('PASS', size), null);
});

test('invalid token truncates safely (never yields a null point that gets dereferenced)', () => {
  const r = buildPvPreview(['D4', 'Z99', 'Q16'], { size, board: empty(), toPlay: 'B' });
  assert.equal(r.truncated, true);
  assert.equal(r.steps.length, 2);
  assert.equal(r.steps[1]!.kind, 'invalid');
  assert.ok(r.drawable.every((s) => s.point !== null));
  for (const bad of ['I5', '', 'A0', 'A20', 'T19x', 'hello']) assert.equal(parseGtp(bad, size), undefined, `rejects ${JSON.stringify(bad)}`);
  assert.deepEqual(buildPvPreview(null, { size, board: empty(), toPlay: 'B' }).steps, []);
  assert.deepEqual(buildPvPreview([], { size, board: empty(), toPlay: 'B' }).steps, []);
});

test('without a simulator: occupied and repeated points are not drawn over, and flagged uncertain', () => {
  const b = empty();
  b[15]![3] = 'B'; // D4 已有黑子
  const r = buildPvPreview(['D4', 'Q16', 'Q16'], { size, board: b, toPlay: 'W' });
  assert.deepEqual(r.steps.map((s) => s.kind), ['occupied', 'stone', 'repeat']);
  assert.equal(r.uncertain, true);
  assert.equal(r.drawable.length, 1, 'only the genuinely empty point is drawn');
});

test('with an injected rules simulator: captures are applied, repeats resolve, illegal stops', () => {
  // 假的规则引擎：Q16 提走 D4 的子；K10 视为非法
  const sim: Simulate = (board, { color, point }) => {
    if (point.x === 9 && point.y === 9) return null;
    const next = board.map((row) => row.slice());
    const captured = point.x === 15 && point.y === 3 && next[15]![3] ? [{ x: 3, y: 15 }] : [];
    for (const c of captured) next[c.y]![c.x] = null;
    next[point.y]![point.x] = color;
    return { board: next, captured };
  };
  const b = empty(); b[15]![3] = 'B';
  const r = buildPvPreview(['Q16', 'D4', 'K10', 'A1'], { size, board: b, toPlay: 'W', simulate: sim });
  assert.deepEqual(r.steps.map((s) => s.kind), ['stone', 'stone', 'illegal']);
  assert.deepEqual(r.steps[0]!.captured, [{ x: 3, y: 15 }]);
  assert.equal(r.uncertain, false, 'the simulator removed the ambiguity');
  assert.equal(r.truncated, true);
});

test('maxSteps limits long PVs and marks truncation', () => {
  const pv = Array.from({ length: 40 }, (_, i) => `${'ABCDEFGHJ'[i % 9]}${(i % 18) + 1}`);
  const r = buildPvPreview(pv, { size, board: empty(), toPlay: 'B', maxSteps: 10 });
  assert.equal(r.steps.length, 10);
  assert.equal(r.truncated, true);
});

test('does not mutate the input board', () => {
  const b = empty();
  const snapshot = JSON.stringify(b);
  buildPvPreview(['D4', 'Q16'], { size, board: b, toPlay: 'B', simulate: (bd, m) => { const n = bd.map((r) => r.slice()); n[m.point.y]![m.point.x] = m.color; return { board: n, captured: [] }; } });
  assert.equal(JSON.stringify(b), snapshot);
});
