import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTerritory } from '../src/territory';

function board5(): ('B' | 'W' | null)[][] {
  const b = Array.from({ length: 5 }, () => Array<'B' | 'W' | null>(5).fill(null));
  b[0]![0] = 'B';
  return b;
}

test('territory: whole dead group and Japanese prisoners are counted', () => {
  const size = { w: 5, h: 5 };
  const ownership = Array<number>(25).fill(0);
  ownership[0] = -1; // (0,0) is white-owned, black stone dead
  const japanese = assessTerritory({
    size, board: board5(), ownership, rules: 'japanese', komi: 0,
    captures: { B: 2, W: 1 },
  });
  assert.equal(japanese.deadBlack, 1);
  assert.equal(japanese.whiteTerritory, 1);
  // white: 1 point territory + 1 dead black prisoner + 1 capture
  assert.equal(japanese.whiteScore, 3);
  assert.equal(japanese.blackScore, 2);

  const chinese = assessTerritory({
    size, board: board5(), ownership, rules: 'chinese', komi: 0,
    captures: { B: 2, W: 1 },
  });
  // area: no prisoner count; white gets the dead point
  assert.equal(chinese.whiteScore, 1);
  assert.equal(chinese.blackScore, 0);
});
