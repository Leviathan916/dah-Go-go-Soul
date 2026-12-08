import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, parseSgf, parseSgfAll, SgfParseError, decodeSgfBytes, gtpToPoint, pointToGtp, sgfToPoint, pointToSgf } from '../src/index';

const SAMPLE = `(;GM[1]FF[4]CA[UTF-8]SZ[19]KM[7.5]RU[Japanese]PB[黑棋]PW[白棋]RE[B+R]
C[开局 \\] 注释 \\\\ 反斜杠]
;B[pd];W[dd]C[白 4-4]TR[pd][dd]
(;B[qp]LB[qp:A][pp:好手]SQ[aa:cc])
(;B[dp];W[pq]
  (;B[oq])
  (;B[qo]))
)`;

test('parses variation tree, comments, markers and escapes', () => {
  const g = parseSgf(SAMPLE);
  assert.equal(g.info.size.w, 19);
  assert.equal(g.info.komi, 7.5);
  assert.equal(g.info.playerBlack, '黑棋');
  assert.equal(g.root.comment, '开局 ] 注释 \\ 反斜杠');
  const b1 = g.root.children[0]!;
  assert.deepEqual(b1.move, { color: 'B', point: { x: 15, y: 3 } });
  const w1 = b1.children[0]!;
  assert.equal(w1.comment, '白 4-4');
  assert.equal(w1.markers.filter((m) => m.kind === 'TR').length, 2);
  assert.equal(w1.children.length, 2); // 两个变化
  const [v1, v2] = w1.children;
  assert.equal(v1!.markers.filter((m) => m.kind === 'SQ').length, 9); // aa:cc 压缩矩形展开 3x3
  assert.deepEqual(v1!.markers.find((m) => m.kind === 'LB' && m.label === '好手')?.point, { x: 15, y: 15 });
  assert.equal(v2!.children[0]!.children.length, 2); // 嵌套分支
});

test('round-trips: serialize → parse yields same tree', () => {
  const a = parseSgf(SAMPLE);
  const g = Game.fromSgf(SAMPLE);
  const b = parseSgf(g.toSgf());
  const dump = (n: typeof a.root): unknown => ({
    m: n.move, c: n.comment, mk: n.markers, ch: n.children.map(dump),
  });
  assert.deepEqual(dump(b.root), dump(a.root));
  assert.equal(b.info.rules, 'Japanese');
});

test('unknown properties survive round-trip', () => {
  const g = Game.fromSgf('(;GM[1]SZ[9]PC[Tokyo]TM[600];B[ee]MN[1]XX[a][b])');
  const out = g.toSgf();
  assert.match(out, /PC\[Tokyo]/);
  assert.match(out, /TM\[600]/);
  assert.match(out, /XX\[a]\[b]/);
});

test('move in root node is split into root + child', () => {
  const g = parseSgf('(;GM[1]SZ[9];B[ee])'); // 正常情形
  assert.equal(g.root.children.length, 1);
  const q = parseSgf('(;GM[1]SZ[9]B[ee];W[cc])'); // 根节点带着法
  assert.equal(q.root.move, null);
  assert.equal(q.root.children[0]!.move!.color, 'B');
  assert.equal(q.root.children[0]!.children[0]!.move!.color, 'W');
});

test('non-square boards, SZ[w:h]', () => {
  const g = parseSgf('(;GM[1]SZ[13:9];B[ma];W[ci])');
  assert.deepEqual(g.info.size, { w: 13, h: 9 });
  assert.deepEqual(g.root.children[0]!.move!.point, { x: 12, y: 0 });
  assert.match(Game.fromSgf('(;SZ[13:9])').toSgf(), /SZ\[13:9]/);
});

test('handicap: HA without AB gets standard stones, white moves first', () => {
  const g = Game.fromSgf('(;GM[1]SZ[19]HA[4];W[ce])'); // 原 W[dd] 落在让子星位上，是非法着法
  assert.equal(g.warnings.length, 1);
  assert.equal(g.getSnapshot().board.flat().filter((s) => s === 'B').length, 4);
  assert.equal(g.exportPosition(g.lineThrough().at(-1)!).initialPlayer, 'W');
});

test('pass representations: [] and [tt]', () => {
  const g = parseSgf('(;SZ[19];B[];W[tt])');
  assert.equal(g.root.children[0]!.move!.point, null);
  assert.equal(g.root.children[0]!.children[0]!.move!.point, null);
  assert.equal(pointToSgf(null), '');
});

test('collection with several games + truncated file tolerance', () => {
  assert.equal(parseSgfAll('(;SZ[9];B[ee])(;SZ[13];B[gg])').length, 2);
  const g = parseSgf('(;SZ[9];B[ee];W[cc]'); // 缺右括号
  assert.equal(g.root.children[0]!.children.length, 1);
});

test('errors: unterminated value / no tree / bad size', () => {
  assert.throws(() => parseSgf('(;C[abc'), SgfParseError);
  assert.throws(() => parseSgf('hello world'), SgfParseError);
  assert.throws(() => parseSgf('(;SZ[0])'), SgfParseError);
});

test('deep (3000-move) game does not overflow the stack', () => {
  let s = '(;SZ[19]';
  for (let i = 0; i < 3000; i++) s += `;${i % 2 ? 'W' : 'B'}[${String.fromCharCode(97 + (i % 19))}${String.fromCharCode(97 + ((i * 7) % 19))}]`;
  const g = Game.fromSgf(s + ')');
  assert.equal(g.lineThrough().length, 3001);
  assert.ok(g.toSgf().length > 3000 * 5);
});

test('coordinate helpers: GTP skips I, row 1 at bottom', () => {
  const size = { w: 19, h: 19 };
  assert.equal(pointToGtp({ x: 8, y: 0 }, size), 'J19');
  assert.deepEqual(gtpToPoint('q16', size), { x: 15, y: 3 });
  assert.equal(gtpToPoint('I5', size), undefined);
  assert.equal(gtpToPoint('pass', size), null);
  assert.equal(gtpToPoint('T20', size), undefined);
  assert.deepEqual(sgfToPoint('sa', size), { x: 18, y: 0 });
  assert.equal(sgfToPoint('zz', size), undefined);
  assert.equal(pointToGtp({ x: 0, y: 8 }, { w: 9, h: 9 }), 'A1');
});

test('decodeSgfBytes handles GBK declared via CA', () => {
  // "(;CA[GBK]C[中文])" with 中文 encoded as GBK: D6 D0 CE C4
  const bytes = new Uint8Array([...Buffer.from('(;CA[GBK]C['), 0xd6, 0xd0, 0xce, 0xc4, ...Buffer.from('])')]);
  assert.equal(parseSgf(decodeSgfBytes(bytes)).root.comment, '中文');
  assert.equal(parseSgf(decodeSgfBytes(Buffer.from('(;C[你好])'))).root.comment, '你好');
});

test('SGF parser ignores out-of-range KM instead of poisoning evaluation', () => {
  const game = Game.fromSgf('(;GM[1]FF[4]SZ[19]KM[375]RU[chinese])', { mode: 'lenient' });
  assert.equal(game.getSnapshot().info.komi, 7.5);
});
