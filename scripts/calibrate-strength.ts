/**
 * 真实 SGF 对局库棋力校准脚本：
 * 读取指定目录下的 .sgf 文件（从棋谱 BR/WR 段位标签提取已知段位），
 * 使用真实 KataGo 跑通 evaluateGameWithHost，生成可追溯的 StrengthCalibrationProfile JSON。
 *
 * 运行方式：
 *   KATAGO_BIN=/path/katago KATAGO_MODEL=/path/model.bin.gz KATAGO_CFG=/path/analysis.cfg \
 *   SGF_CORPUS_DIR=/path/to/sgfs CALIBRATION_OUT=reports/strength-calibration.json \
 *     node --import tsx scripts/calibrate-strength.ts
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { Game } from '@gosoul/core';
import { KataGoEngine } from '@gosoul/engine';
import {
  calibrateStrengthProfile,
  evaluateGameWithHost,
  type CalibrationSample,
} from '@gosoul/evaluator';

const { KATAGO_BIN, KATAGO_MODEL, KATAGO_CFG, SGF_CORPUS_DIR } = process.env;
if (!KATAGO_BIN || !KATAGO_MODEL || !KATAGO_CFG || !SGF_CORPUS_DIR) {
  console.error('请设置 KATAGO_BIN / KATAGO_MODEL / KATAGO_CFG / SGF_CORPUS_DIR');
  process.exit(2);
}

const outPath = process.env.CALIBRATION_OUT ?? 'reports/strength-calibration.json';
const visits = Number(process.env.KATAGO_VISITS ?? 50);

const engine = new KataGoEngine({
  executable: KATAGO_BIN,
  modelPath: KATAGO_MODEL,
  configPath: KATAGO_CFG,
  prefixArgs: process.env.KATAGO_PREFIX_ARGS ? JSON.parse(process.env.KATAGO_PREFIX_ARGS) : [],
});

try {
  await engine.start();
  const files = (await fs.readdir(SGF_CORPUS_DIR)).filter((f) => f.endsWith('.sgf'));
  const samples: CalibrationSample[] = [];
  let skipped = 0;

  for (const file of files) {
    try {
    const raw = await fs.readFile(path.join(SGF_CORPUS_DIR, file), 'utf8');
    const game = Game.fromSgf(raw, { mode: 'lenient' });
    const spec = game.exportLine();
    const turns = spec.moves.map((_, i) => i);
    const evals = await engine.analyzeTurns(spec, turns, { maxVisits: visits, topN: 5 });
    const line = game.lineThrough();
    for (let i = 0; i < evals.length; i++) {
      const node = line[i];
      if (node) game.evalCache.set(node.id, evals[i]!);
    }

    const report = await evaluateGameWithHost({
      game,
      gameId: file,
      configHash: 'calibration-run',
      engine,
      supplementalVisits: visits,
    });

    if (game.info.rankBlack && report.strength.black.effectiveMoves >= 30) {
      samples.push({
        actualRank: game.info.rankBlack,
        avgScoreLoss: report.byPhase.all.black.avgScoreLoss,
        goodRate: report.byPhase.all.black.agreement.goodRate,
        effectiveMoves: report.strength.black.effectiveMoves,
      });
    }
    if (game.info.rankWhite && report.strength.white.effectiveMoves >= 30) {
      samples.push({
        actualRank: game.info.rankWhite,
        avgScoreLoss: report.byPhase.all.white.avgScoreLoss,
        goodRate: report.byPhase.all.white.agreement.goodRate,
        effectiveMoves: report.strength.white.effectiveMoves,
      });
    }
    } catch (error) {
      skipped++;
      console.warn(`跳过 ${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (skipped) console.warn(`共跳过 ${skipped} 个无效/不可信棋谱`);

  const minSamples = Number(process.env.MIN_CALIBRATION_SAMPLES ?? 30);
  const profile = calibrateStrengthProfile(path.basename(SGF_CORPUS_DIR), samples, Date.now(), minSamples);
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, JSON.stringify(profile, null, 2), 'utf8');
  console.log(`校准完成：${samples.length} 个有效样本 -> ${outPath}`);
} finally {
  await engine.stop();
}
