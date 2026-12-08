import type { Color } from '@gosoul/core';
import type { MoveTimelinePoint, StrengthEstimate } from './types';

export const MIN_EFFECTIVE_MOVES_FOR_STRENGTH = 30;

/**
 * 分阶段加权 + 垃圾时间过滤的棋力区间估计：
 * - 过滤黑方胜率 > threshold 或 < 1 - threshold 的垃圾时间着法（默认 0.98）
 * - 有效手数 < 30 时严禁输出段位，固定返回 "样本量不足"
 * - 有效手数 >= 30 时输出估计段位区间 + 置信度 + 可追溯依据
 */
export function estimateStrength(
  timeline: MoveTimelinePoint[],
  color: Color,
  garbageTimeThreshold = 0.98,
): StrengthEstimate {
  const effective = timeline.filter((pt) => {
    if (pt.color !== color) return false;
    if (pt.tier === 'uncertain') return false;
    if (pt.blackWinrate > garbageTimeThreshold || pt.blackWinrate < 1 - garbageTimeThreshold) return false;
    return true;
  });

  const effectiveMoves = effective.length;
  if (effectiveMoves < MIN_EFFECTIVE_MOVES_FOR_STRENGTH) {
    return {
      rankRange: '样本量不足',
      confidence: 'insufficient',
      effectiveMoves,
      basisNote: `有效手数 ${effectiveMoves} 手（低于 ${MIN_EFFECTIVE_MOVES_FOR_STRENGTH} 手阈值，不输出段位估计）`,
    };
  }

  const avgLoss = effective.reduce((s, p) => s + p.scoreLoss, 0) / effectiveMoves;
  const avgWinrateLoss = effective.reduce((s, p) => s + p.winrateLoss, 0) / effectiveMoves;
  const top1Rate = effective.filter((p) => p.isTop1).length / effectiveMoves;
  const top5Rate = effective.filter((p) => p.isTop5).length / effectiveMoves;
  const goodRate = effective.filter((p) => p.isGoodOrBetter).length / effectiveMoves;
  const avgDifficulty = effective.reduce((s, p) => s + (p.difficulty.complexityC + p.difficulty.precisionPressureP + p.difficulty.tacticalVolatilityT) / 3, 0) / effectiveMoves;

  // 多维启发式（未校准）：目差/胜率损失、Top1/Top5/好手率、难度原始分。
  // 权重必须由真实对局库回归校准；在完成校准前不得把该区间当作官方段位。
  const composite = avgLoss + avgWinrateLoss * 8 + (1 - top1Rate) * 1.0 + (1 - top5Rate) * 0.4 + (1 - goodRate) * 0.8 + avgDifficulty * 0.5;
  let rankRange: string;
  if (composite <= 1.0) {
    rankRange = '业余 6段 – 职业初段';
  } else if (composite <= 1.8) {
    rankRange = '业余 5段 – 6段';
  } else if (composite <= 2.8) {
    rankRange = '业余 3段 – 5段';
  } else if (composite <= 4.2) {
    rankRange = '业余 1段 – 3段';
  } else if (composite <= 6.5) {
    rankRange = '业余 5级 – 1段';
  } else {
    rankRange = '业余 10级 – 5级';
  }

  const confidence: StrengthEstimate['confidence'] =
    effectiveMoves >= 80 ? 'high' : effectiveMoves >= 50 ? 'medium' : 'low';

  return {
    rankRange,
    confidence,
    effectiveMoves,
    basisNote: `启发式区间（未校准）：基于 ${effectiveMoves} 手有效局面（剔除胜率 >${Math.round(garbageTimeThreshold * 100)}% 垃圾时间），平均目差损失 ${avgLoss.toFixed(2)}，平均胜率损失 ${(avgWinrateLoss * 100).toFixed(2)}%，一选吻合 ${(top1Rate * 100).toFixed(1)}%，前五吻合 ${(top5Rate * 100).toFixed(1)}%，好手率 ${(goodRate * 100).toFixed(1)}%，平均难度 ${(avgDifficulty * 100).toFixed(1)}`, 
  };
}
