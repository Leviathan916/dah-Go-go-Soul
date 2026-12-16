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

test('territory: empty board does not turn ownership noise into territory', () => {
  const size = { w: 19, h: 19 };
  const board = Array.from({ length: 19 }, () => Array<'B' | 'W' | null>(19).fill(null));
  // 模拟 KataGo 空盘 ownership 的正偏噪声
  const ownership = Array.from({ length: 361 }, (_, i) => (i % 7 === 0 ? 0.4 : 0.02));
  const t = assessTerritory({ size, board, ownership, rules: 'chinese', komi: 7.5, captures: { B: 0, W: 0 } });
  assert.equal(t.blackScore, 0);
  assert.equal(t.whiteScore, 0);
  assert.equal(t.lead, -7.5); // 空盘只应是白贴目领先
});

test('territory: Chinese 2002 splits neutral points between two living groups', () => {
  const size = { w: 5, h: 5 };
  const board = Array.from({ length: 5 }, () => Array<'B' | 'W' | null>(5).fill(null));
  board[0]![0] = 'B';
  board[4]![4] = 'W';
  const ownership = Array<number>(25).fill(0); // 中立，无领地归属
  const t = assessTerritory({ size, board, ownership, rules: 'chinese', komi: 7.5, captures: { B: 0, W: 0 } });
  assert.equal(t.neutralPoints, 23);
  assert.equal(t.blackScore, 12.5); // 1 活子 + 23/2
  assert.equal(t.whiteScore, 12.5); // 1 活子 + 23/2
  assert.equal(t.lead, -7.5); // 双方各半，只剩贴目
});

test('territory: Japanese/Korean territory mode counts prisoners and excludes neutral dame', () => {
  const size = { w: 5, h: 5 };
  const board = Array.from({ length: 5 }, () => Array<'B' | 'W' | null>(5).fill(null));
  board[0]![0] = 'B';
  board[4]![4] = 'W';
  const ownership = Array<number>(25).fill(0);
  ownership[1] = 0.8;  // 黑空 1 目
  ownership[23] = -0.8; // 白空 1 目
  const jp = assessTerritory({ size, board, ownership, rules: 'japanese', komi: 6.5, captures: { B: 3, W: 1 } });
  assert.equal(jp.scoringMode, 'territory');
  assert.equal(jp.blackPrisoners, 3);
  assert.equal(jp.whitePrisoners, 1);
  assert.equal(jp.blackScore, 4); // 1 空 + 3 提子（不计公气）
  assert.equal(jp.whiteScore, 2); // 1 空 + 1 提子（不计公气）
  assert.equal(jp.lead, 4 - 2 - 6.5);
});
