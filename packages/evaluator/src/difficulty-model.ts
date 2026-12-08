import type { Evaluation } from '@gosoul/core';
import type { DifficultyMetrics } from './types';

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

/**
 * 局面发挥难度三项原始指标（权重未校准前仅输出原始子指标，calibrated = false）：
 * - complexityC: Top-5 候选先验概率分布的归一化香农熵
 * - precisionPressureP: 一选与二选目差断崖压力（1 - exp(-gap / 3)）
 * - tacticalVolatilityT: Top-5 候选胜率标准差的归一化值
 */
export function computeDifficultyMetrics(rootEval?: Evaluation): DifficultyMetrics {
  if (!rootEval || rootEval.candidates.length === 0) {
    return { complexityC: 0, precisionPressureP: 0, tacticalVolatilityT: 0, calibrated: false };
  }

  const top5 = rootEval.candidates.slice(0, 5);
  const k = top5.length;

  // 1. Complexity C: Shannon entropy of priors over top-k
  let complexityC = 0;
  if (k > 1) {
    const priors = top5.map((c) => Math.max(0, c.prior));
    const sum = priors.reduce((acc, p) => acc + p, 0);
    if (sum > 0) {
      let entropy = 0;
      for (const p of priors) {
        const prob = p / sum;
        if (prob > 0) entropy -= prob * Math.log(prob);
      }
      complexityC = clamp01(entropy / Math.log(k));
    }
  }

  // 2. Precision Pressure P: Top-1 vs Top-2 scoreLead gap
  let precisionPressureP = 0;
  if (k >= 2) {
    const gap = Math.abs(top5[0]!.scoreLead - top5[1]!.scoreLead);
    precisionPressureP = clamp01(1 - Math.exp(-gap / 3.0));
  }

  // 3. Tactical Volatility T: standard deviation of top-5 winrates
  let tacticalVolatilityT = 0;
  if (k >= 2) {
    const mean = top5.reduce((acc, c) => acc + c.winrate, 0) / k;
    const variance = top5.reduce((acc, c) => acc + (c.winrate - mean) ** 2, 0) / k;
    const std = Math.sqrt(variance);
    tacticalVolatilityT = clamp01(std / 0.25);
  }

  return {
    complexityC,
    precisionPressureP,
    tacticalVolatilityT,
    calibrated: false,
  };
}
