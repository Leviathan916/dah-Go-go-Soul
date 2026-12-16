/**
 * 真实 KataGo 端到端冒烟测试：验证 evaluateGameWithHost + allowMoves 定向补算。
 *
 * 运行方式：
 *   KATAGO_BIN=/path/katago KATAGO_MODEL=/path/model.bin.gz KATAGO_CFG=/path/analysis.cfg \
 *     node --import tsx scripts/smoke-evaluator-allowmoves.ts
 */
import { Game } from '@gosoul/core';
import { KataGoEngine } from '@gosoul/engine';
import { evaluateGameWithHost } from '@gosoul/evaluator';

const { KATAGO_BIN, KATAGO_MODEL, KATAGO_CFG } = process.env;
if (!KATAGO_BIN || !KATAGO_MODEL || !KATAGO_CFG) {
  console.error('请设置 KATAGO_BIN / KATAGO_MODEL / KATAGO_CFG');
  process.exit(2);
}

const visits = Number(process.env.KATAGO_VISITS ?? 50);
const engine = new KataGoEngine({
  executable: KATAGO_BIN,
  modelPath: KATAGO_MODEL,
  configPath: KATAGO_CFG,
  prefixArgs: process.env.KATAGO_PREFIX_ARGS ? JSON.parse(process.env.KATAGO_PREFIX_ARGS) : [],
});

const ok = (cond: boolean, msg: string) => {
  console.log(cond ? '  ✓' : '  ✗', msg);
  if (!cond) process.exitCode = 1;
};

try {
  await engine.start();

  // 构造一局含“未入 Top-1 候选”的棋谱：第 1 手黑下 A1（角上一路，绝不会进入 topN=1 候选）
  const game = Game.create({ komi: 7.5, rules: 'chinese' });
  const rootId = game.current.id;
  const rootEval = await engine.analyze(game.exportPosition(game.current), {
    maxVisits: visits,
    topN: 1,
  });
  game.evalCache.set(rootId, rootEval);
  game.play({ x: 0, y: 18 }); // A1

  const report = await evaluateGameWithHost({
    game,
    gameId: 'smoke-allowmoves',
    configHash: 'smoke-cfg',
    engine,
    supplementalVisits: visits,
  });

  ok(report.timeline.length === 1, `timeline length = ${report.timeline.length}`);
  ok(report.provenance.movesNeedingAllowMoves.length === 0, 'allowMoves 补算已清零 movesNeedingAllowMoves');
  const firstMove = report.timeline[0]!;
  ok(firstMove.tier !== 'uncertain', `A1 补算后质量定级 = ${firstMove.tier} (scoreLoss=${firstMove.scoreLoss.toFixed(2)})`);
  ok(firstMove.scoreLoss > 1.0, `A1 一路着法目差损失 > 1.0 (got ${firstMove.scoreLoss.toFixed(2)})`);
  ok(report.strength.black.experimentalLabel === '实验/未校准', '棋力估计保持 实验/未校准 标签');
} finally {
  await engine.stop();
}
