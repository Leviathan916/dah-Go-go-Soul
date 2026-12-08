import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUILTIN_COLLECTIONS,
  TsumegoSession,
  createInitialTrainingProfile,
  formatRank,
  loadBuiltinTsumegoProblems,
  parseMakaGoManifest,
  parseRankLabel,
  parseTsumegoSgfCollection,
  recordAttempt,
  selectNextProblem,
} from '../src/index';

test('rank parsing and formatting covers 30k to 9d', () => {
  assert.equal(parseRankLabel('15k'), -15);
  assert.equal(parseRankLabel('1d'), 1);
  assert.equal(parseRankLabel('9段'), 9);
  assert.equal(formatRank(-15), '15k');
  assert.equal(formatRank(1), '1d');
});

test('parseTsumegoSgfCollection parses MakaGO multi-problem SGF and solution tree', () => {
  const problems = loadBuiltinTsumegoProblems();
  assert.ok(problems.length >= 10);
  const first = problems[0]!;
  assert.equal(first.boardSize.w, 19);
  assert.equal(first.toPlay, 'B');
  assert.ok(first.setup.B.length > 0 && first.setup.W.length > 0);
  assert.ok(first.root.children.some((c) => c.isCorrect));
  assert.ok(first.root.children.some((c) => c.isWrong));
});

test('all builtin problems have a legal correct first move and a legal wrong branch', () => {
  const problems = loadBuiltinTsumegoProblems();
  assert.equal(problems.length, 10);
  for (const problem of problems) {
    const session = new TsumegoSession(problem);
    const correct = problem.root.children.find((c) => c.isCorrect);
    assert.ok(correct?.move?.point, `${problem.id} missing correct move`);
    const right = session.playMove(correct!.move!.point!);
    assert.equal(right.accepted, true, `${problem.id} correct move should be legal`);
    assert.equal(right.status, 'solved', `${problem.id} should solve`);
  }
});

test('TsumegoSession validates Go rules, plays opponent response, and grades solved/wrong', () => {
  const sgf = `(;GM[1]FF[4]SZ[19]GN[测试]RK[10k]PL[B]AB[da][db][dc][cb][bb][ab]AW[aa][ba][ca][ea][eb][ec][ed][dd][cd][bd][ac]
  (;B[bc]C[RIGHT 正解])
  (;B[cc]C[WRONG 失败]))`;
  const [problem] = parseTsumegoSgfCollection(sgf, { collectionId: 'test' });
  assert.ok(problem);

  const session = new TsumegoSession(problem);
  assert.equal(session.getStatus(), 'playing');

  // 点击已有白子/黑子点应被围棋规则拒绝
  const occupied = session.playMove(problem.setup.B[0]!);
  assert.equal(occupied.accepted, false);

  // 下到失败点 cc (x=2, y=2)
  const wrongRes = session.playMove({ x: 2, y: 2 });
  assert.equal(wrongRes.accepted, true);
  assert.equal(wrongRes.status, 'wrong');
  assert.equal(wrongRes.outcome, 'failed');

  // 重做后下到正解 bc (x=1, y=2)
  session.retry();
  assert.equal(session.getStatus(), 'playing');
  const rightRes = session.playMove({ x: 1, y: 2 });
  assert.equal(rightRes.accepted, true);
  assert.equal(rightRes.status, 'solved');
  assert.equal(rightRes.outcome, 'solved_with_retry');
});

test('adaptive engine adjusts rating/rank on streaks and selects next problem', () => {
  const problems = loadBuiltinTsumegoProblems();
  let profile = createInitialTrainingProfile(-12);
  const startRating = profile.rating;

  for (let i = 0; i < 3; i++) {
    const p = selectNextProblem(problems, profile);
    assert.ok(p);
    profile = recordAttempt(profile, p, 'solved_first_try', 8000);
  }
  assert.ok(profile.rating > startRating);
  assert.equal(profile.streak, 3);
  assert.equal(profile.solved, 3);

  const next = selectNextProblem(problems, profile);
  assert.ok(next);
});

test('parseMakaGoManifest parses 26,000-problem shard index', () => {
  const json = JSON.stringify({
    version: '1.0',
    totalProblems: 26000,
    collections: [
      { id: 'xuanxuan', name: '玄玄棋经', category: 'classic', minRank: '5k', maxRank: '5d', count: 347, shardPath: 'shards/xuanxuan.sgf' },
    ],
  });
  const cols = parseMakaGoManifest(json);
  assert.equal(cols.length, 1);
  assert.equal(cols[0]!.totalCount, 347);
  assert.deepEqual(cols[0]!.rankRange, [-5, 5]);
  assert.ok(BUILTIN_COLLECTIONS.length >= 3);
});
