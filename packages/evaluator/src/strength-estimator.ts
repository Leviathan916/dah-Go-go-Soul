import type { Color } from '@gosoul/core';
import { isStrengthModelReliable, predictRankOrdinal, trainStrengthModel } from './strength-model';
import type {
  CalibrationSample,
  MoveTimelinePoint,
  StrengthCalibrationBucket,
  StrengthCalibrationProfile,
  StrengthEstimate,
} from './types';

export const MIN_EFFECTIVE_MOVES_FOR_STRENGTH = 30;
export const MIN_CALIBRATION_SAMPLES = 30;

/** 段位字符串 → 有序数值（18k=0 … 1k=17，1d=19 … 9d=27，Pro=30）；无法识别返回 0。 */
export function rankOrdinal(rank: string): number {
  const m = /(\d+)\s*([kd])/i.exec(rank);
  if (!m) return 0;
  const n = Number(m[1]);
  return m[2].toLowerCase() === 'd' ? 18 + n : 18 - n;
}

const DEFAULT_EXPERIMENTAL_BUCKETS: StrengthCalibrationBucket[] = [
  { rankRange: '业余 6段 – 职业初段', maxAvgScoreLoss: 0.7, minGoodRate: 0.75, sampleCount: 0 },
  { rankRange: '业余 5段 – 6段', maxAvgScoreLoss: 1.2, minGoodRate: 0.65, sampleCount: 0 },
  { rankRange: '业余 3段 – 5段', maxAvgScoreLoss: 1.9, minGoodRate: 0.55, sampleCount: 0 },
  { rankRange: '业余 1段 – 3段', maxAvgScoreLoss: 3.0, minGoodRate: 0.0, sampleCount: 0 },
  { rankRange: '业余 5级 – 1段', maxAvgScoreLoss: 5.0, minGoodRate: 0.0, sampleCount: 0 },
  { rankRange: '业余 10级 – 5级', maxAvgScoreLoss: Number.POSITIVE_INFINITY, minGoodRate: 0.0, sampleCount: 0 },
];

/**
 * 使用真实对局库样本校准棋力分档阈值。
 * 按段位分组统计有效样本的 P75 平均目差损失与 P25 好手率，生成可追溯的校准档案。
 */
export function calibrateStrengthProfile(
  corpusName: string,
  samples: CalibrationSample[],
  calibratedAt = Date.now(),
  minSamples = MIN_CALIBRATION_SAMPLES,
): StrengthCalibrationProfile {
  const valid = samples.filter((s) => s.effectiveMoves >= MIN_EFFECTIVE_MOVES_FOR_STRENGTH && Number.isFinite(s.avgScoreLoss));
  if (valid.length < minSamples) {
    throw new Error(`校准失败：有效样本 ${valid.length} 个，低于最低要求 ${minSamples} 个（不要用玩具样本生成“已校准”档案）`);
  }

  const byRank = new Map<string, CalibrationSample[]>();
  for (const s of valid) {
    const arr = byRank.get(s.actualRank) ?? [];
    arr.push(s);
    byRank.set(s.actualRank, arr);
  }

  const buckets: StrengthCalibrationBucket[] = [];
  for (const [rankRange, list] of byRank) {
    const losses = list.map((x) => x.avgScoreLoss).sort((a, b) => a - b);
    const goods = list.map((x) => x.goodRate).sort((a, b) => a - b);
    const p75Loss = losses[Math.min(losses.length - 1, Math.floor(losses.length * 0.75))]!;
    const p25Good = goods[Math.max(0, Math.floor(goods.length * 0.25))]!;
    buckets.push({
      rankRange,
      maxAvgScoreLoss: p75Loss,
      minGoodRate: p25Good,
      sampleCount: list.length,
    });
  }

  // 先按弱→强排序并做单调化，避免小样本噪声出现“5d 比 8d 更强”的分桶。
  buckets.sort((a, b) => rankOrdinal(a.rankRange) - rankOrdinal(b.rankRange));
  for (let i = 1; i < buckets.length; i++) {
    const prev = buckets[i - 1]!;
    const cur = buckets[i]!;
    if (cur.maxAvgScoreLoss > prev.maxAvgScoreLoss) cur.maxAvgScoreLoss = prev.maxAvgScoreLoss;
    if (cur.minGoodRate < prev.minGoodRate) cur.minGoodRate = prev.minGoodRate;
  }

  const withTop1 = valid.filter((s) => typeof s.top1Rate === 'number').length;
  const model = withTop1 >= 20 ? trainStrengthModel(valid, rankOrdinal) : undefined;

  return {
    calibrated: true,
    corpusName,
    sampleCount: valid.length,
    calibratedAt,
    buckets,
    ...(model ? { model } : {}),
  };
}

/**
 * 分阶段加权 + 垃圾时间过滤的棋力区间估计：
 * - 过滤黑方胜率 > threshold 或 < 1 - threshold 的垃圾时间着法（默认 0.98）
 * - 有效手数 < 30 时严禁输出段位，固定返回 "样本量不足"
 * - 未传入真实对局库校准档案时，强制标记 calibrated = false 与 experimentalLabel = "实验/未校准"
 */
export function estimateStrength(
  timeline: MoveTimelinePoint[],
  color: Color,
  garbageTimeThreshold = 0.98,
  calibrationProfile?: StrengthCalibrationProfile,
): StrengthEstimate {
  const hasModel = !!calibrationProfile?.model;
  const isCalibrated = !!calibrationProfile?.calibrated
    && calibrationProfile.buckets.length > 0
    && (!hasModel || isStrengthModelReliable(calibrationProfile.model));
  const experimentalLabel: StrengthEstimate['experimentalLabel'] = isCalibrated ? '已校准' : '实验/未校准';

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
      calibrated: isCalibrated,
      experimentalLabel,
      corpusName: calibrationProfile?.corpusName,
      basisNote: `[${experimentalLabel}] 有效手数 ${effectiveMoves} 手（低于 ${MIN_EFFECTIVE_MOVES_FOR_STRENGTH} 手阈值，不输出段位估计）`,
    };
  }

  if (!isCalibrated) {
    const quality = effective.filter((p) => p.isGoodOrBetter).length / effectiveMoves;
    return {
      rankRange: '未校准（仅评估发挥质量）',
      confidence: effectiveMoves >= 80 ? 'medium' : 'low',
      effectiveMoves,
      calibrated: false,
      experimentalLabel: '实验/未校准',
      basisNote: `[实验/未校准] 基于 ${effectiveMoves} 手有效局面，好手率 ${(quality * 100).toFixed(1)}%；当前校准样本/模型未达到可信门槛，不输出绝对段位，避免把职业棋手误报为 5–6 段。`,
    };
  }

  const avgLoss = effective.reduce((s, p) => s + p.scoreLoss, 0) / effectiveMoves;
  const top1Rate = effective.filter((p) => p.isTop1).length / effectiveMoves;
  const goodRate = effective.filter((p) => p.isGoodOrBetter).length / effectiveMoves;

  const buckets = isCalibrated
    ? [...calibrationProfile.buckets].sort((a, b) => rankOrdinal(b.rankRange) - rankOrdinal(a.rankRange))
    : DEFAULT_EXPERIMENTAL_BUCKETS;
  const avgWinrateLoss = effective.reduce((s, p) => s + p.winrateLoss, 0) / effectiveMoves;
  const rate = (tier: string) => effective.filter((p) => p.tier === tier).length / effectiveMoves;
  const avgDifficulty = effective.reduce((acc, p) => ({
    c: acc.c + p.difficulty.complexityC,
    p: acc.p + p.difficulty.precisionPressureP,
    t: acc.t + p.difficulty.tacticalVolatilityT,
  }), { c: 0, p: 0, t: 0 });
  let matched = buckets[buckets.length - 1]!;
  let modelText = '';
  if (isCalibrated && calibrationProfile.model) {
    const predicted = predictRankOrdinal(calibrationProfile.model, {
      actualRank: '', avgScoreLoss: avgLoss, goodRate, top1Rate, avgWinrateLoss,
      blunderRate: rate('blunder'), mistakeRate: rate('mistake'), inaccuracyRate: rate('inaccuracy'), bestRate: rate('best'),
      avgComplexity: avgDifficulty.c / effectiveMoves, avgPrecisionPressure: avgDifficulty.p / effectiveMoves, avgTacticalVolatility: avgDifficulty.t / effectiveMoves,
      effectiveMoves,
    });
    const safePredicted = Math.max(0, Math.min(30, predicted));
    matched = buckets.reduce((best, b) => (
      Math.abs(rankOrdinal(b.rankRange) - safePredicted) < Math.abs(rankOrdinal(best.rankRange) - safePredicted) ? b : best
    ), buckets[buckets.length - 1]!);
    const v = calibrationProfile.model.validation;
    modelText = `，回归预测序位 ${safePredicted.toFixed(1)}（5-fold MAE ${v.mae.toFixed(2)} 级，±1级 ${(v.withinOne * 100).toFixed(0)}%）`;
  } else {
    for (const b of buckets) {
      if (avgLoss <= b.maxAvgScoreLoss && goodRate >= b.minGoodRate) {
        matched = b;
        break;
      }
    }
  }

  const confidence: StrengthEstimate['confidence'] =
    effectiveMoves >= 80 ? 'high' : effectiveMoves >= 50 ? 'medium' : 'low';

  const calibText = isCalibrated
    ? `已校准（对局库：${calibrationProfile!.corpusName}，样本 ${calibrationProfile!.sampleCount} 局）`
    : '实验/未校准（未经真实对局库校准，仅供参考）';

  return {
    rankRange: matched.rankRange,
    confidence,
    effectiveMoves,
    calibrated: isCalibrated,
    experimentalLabel,
    corpusName: calibrationProfile?.corpusName,
    basisNote: `[${calibText}] 基于 ${effectiveMoves} 手有效局面（剔除胜率 >${Math.round(garbageTimeThreshold * 100)}% 垃圾时间），平均目差损失 ${avgLoss.toFixed(2)}，一选吻合 ${(top1Rate * 100).toFixed(1)}%，好手率 ${(goodRate * 100).toFixed(1)}%${modelText}`,
  };
}
