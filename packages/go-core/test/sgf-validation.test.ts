import test from 'node:test';
import assert from 'node:assert/strict';

import {
  Game,
  SgfIllegalMoveError,
  SgfUntrustedPositionError,
  type SgfLoadMode,
} from '../src/index';

const wrap = (body: string, root = 'SZ[9]'): string => `(;GM[1]${root};${body})`;
const strict = (text: string): SgfIllegalMoveError => {
  try {
    Game.fromSgf(text, { mode: 'strict' });
  } catch (error) {
    assert.ok(error instanceof SgfIllegalMoveError, `expected SgfIllegalMoveError, got ${String(error)}`);
    return error;
  }
  throw new Error('expected strict import to throw');
};

test('strict: duplicate point is reported with move number and reason', () => {
  const error = strict(wrap('B[cc];W[dd];B[cc]'));
  assert.equal(error.moveNumber, 3);
  assert.equal(error.reason, 'occupied');
  assert.equal(error.record.nodeId.length > 0, true);
});

test('lenient: illegal move and descendants are kept but marked untrusted (never treated as pass)', () => {
  const game = Game.fromSgf(wrap('B[cc];W[dd];B[cc];W[ee]'), { mode: 'lenient' });
  assert.equal(game.invalidMoves.length, 1);
  const record = game.invalidMoves[0]!;
  assert.equal(record.reason, 'occupied');
  assert.equal(record.moveNumber, 3);

  game.goToEnd();
  const snap = game.getSnapshot();
  assert.equal(snap.trusted, false);
  assert.equal(snap.line.some((entry) => entry.invalid), true);
  assert.throws(
    () => game.exportPosition(game.current),
    (error: unknown) => error instanceof SgfUntrustedPositionError,
  );
  assert.ok(game.toSgf().includes('B[cc]'), 'the illegal move is preserved verbatim, not replaced by pass');
  assert.equal(game.toSgf().includes('B[]'), false);
});

test('strict and lenient: out-of-bounds coordinate', () => {
  const text = wrap('B[zz]');
  const error = strict(text);
  assert.equal(error.moveNumber, 1);
  assert.equal(error.reason, 'invalid-coordinate');

  const game = Game.fromSgf(text, { mode: 'lenient' });
  assert.equal(game.invalidMoves[0]?.reason, 'invalid-coordinate');
  assert.equal(game.invalidMoves[0]?.raw, 'zz');
  game.goToEnd();
  assert.equal(game.getSnapshot().trusted, false);
  assert.throws(() => game.exportPosition(game.current), SgfUntrustedPositionError);
  const roundTrip = game.toSgf();
  assert.ok(roundTrip.includes('B[zz]'), 'raw coordinate survives serialization');
});

test('strict: wrong turn order', () => {
  const error = strict(wrap('B[cc];B[dd]'));
  assert.equal(error.moveNumber, 2);
  assert.equal(error.reason, 'wrong-turn');
});

test('strict: suicide is rejected', () => {
  const error = strict(wrap('B[ab];W[bb];B[ba];W[aa]'));
  assert.equal(error.moveNumber, 4);
  assert.equal(error.reason, 'suicide');
});

test('strict: ko recapture is rejected', () => {
  const text = '(;GM[1]SZ[5]AB[ab][ba][cb]AW[bb][ac][cc][bd]PL[B];B[bc];W[bb])';
  const error = strict(text);
  assert.equal(error.moveNumber, 2);
  assert.equal(error.reason, 'ko');
});

test('lenient: one illegal branch does not affect the other branch', () => {
  const text = wrap('B[dd](;W[ee])(;W[dd])');
  const game = Game.fromSgf(text, { mode: 'lenient' });
  assert.equal(game.invalidMoves.length, 1);
  assert.equal(game.invalidMoves[0]?.reason, 'occupied');

  game.next(); // 进入 B[dd]，两个分支挂在它下面
  const [good, bad] = game.current.children;
  assert.ok(good && bad);
  assert.equal(good.untrustedReason, undefined);
  assert.ok(bad.untrustedReason);

  game.selectNode(good.id);
  assert.equal(game.getSnapshot().trusted, true);
  const spec = game.exportPosition(good);
  assert.equal(spec.moves.length, 2);
  assert.equal(spec.moves[1]?.color, 'W');

  game.selectNode(bad.id);
  assert.equal(game.getSnapshot().trusted, false);
  assert.throws(() => game.exportPosition(bad), SgfUntrustedPositionError);

  // 可信分支仍可继续落子并分析
  game.selectNode(good.id);
  const played = game.play({ x: 5, y: 5 });
  assert.equal(played.ok, true);
  assert.equal(game.getSnapshot().trusted, true);
});

test('strict import failure leaves the existing game untouched', () => {
  const game = Game.fromSgf(wrap('B[cc];W[dd]'));
  const beforeSgf = game.toSgf();
  const beforeCurrent = game.current.id;
  const beforeInvalid = game.invalidMoves.length;

  assert.throws(
    () => game.loadSgf(wrap('B[cc];W[dd];B[cc]'), { mode: 'strict' }),
    (error: unknown) => error instanceof SgfIllegalMoveError,
  );
  assert.equal(game.toSgf(), beforeSgf);
  assert.equal(game.current.id, beforeCurrent);
  assert.equal(game.invalidMoves.length, beforeInvalid);
});

test('loadSgf: lenient marks the new tree, strict keeps behaviour explicit', () => {
  const game = Game.fromSgf(wrap('B[cc]'));
  game.loadSgf(wrap('B[cc];W[dd];B[cc]'), { mode: 'lenient' });
  assert.equal(game.invalidMoves.length, 1);
  assert.equal(game.getSnapshot().trusted, true, 'cursor stays at root, which is still trusted');

  const { mode } = { mode: 'strict' as SgfLoadMode };
  assert.throws(() => game.loadSgf(wrap('B[cc];W[dd];B[cc]'), { mode }), SgfIllegalMoveError);
});
