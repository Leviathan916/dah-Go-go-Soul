import {
  DEFAULT_QUALITY_THRESHOLDS,
  type MoveLossResult,
  type MoveQualityTier,
  type QualityThresholds,
} from './types';

export function mergeThresholds(partial?: Partial<QualityThresholds>): QualityThresholds {
  if (!partial) return DEFAULT_QUALITY_THRESHOLDS;
  return {
    best: partial.best ?? DEFAULT_QUALITY_THRESHOLDS.best,
    good: partial.good ?? DEFAULT_QUALITY_THRESHOLDS.good,
    normal: partial.normal ?? DEFAULT_QUALITY_THRESHOLDS.normal,
    inaccuracy: partial.inaccuracy ?? DEFAULT_QUALITY_THRESHOLDS.inaccuracy,
    mistake: partial.mistake ?? DEFAULT_QUALITY_THRESHOLDS.mistake,
    minVisits: partial.minVisits ?? DEFAULT_QUALITY_THRESHOLDS.minVisits,
  };
}

/**
 * 六档着法质量分类（与交接规范严格一致）：
 * - Best: Ls <= 0.2 && Lw <= 0.01
 * - Good: Ls <= 0.7 && Lw <= 0.02
 * - Normal: Ls <= 2.0 && Lw <= 0.05
 * - Inaccuracy: Ls <= 4.5 && Lw <= 0.12
 * - Mistake: Ls <= 8.0 && Lw <= 0.25
 * - Blunder: Ls > 8.0 || Lw > 0.25
 * - 数据不可信/访问数不足时输出 uncertain
 */
export function classifyMoveQuality(
  loss: Pick<MoveLossResult, 'scoreLoss' | 'winrateLoss' | 'reliable'>,
  thresholds: QualityThresholds = DEFAULT_QUALITY_THRESHOLDS,
): MoveQualityTier {
  if (!loss.reliable) return 'uncertain';
  const ls = Math.max(0, loss.scoreLoss);
  const lw = Math.max(0, loss.winrateLoss);

  if (ls <= thresholds.best.maxScoreLoss && lw <= thresholds.best.maxWinrateLoss) return 'best';
  if (ls <= thresholds.good.maxScoreLoss && lw <= thresholds.good.maxWinrateLoss) return 'good';
  if (ls <= thresholds.normal.maxScoreLoss && lw <= thresholds.normal.maxWinrateLoss) return 'normal';
  if (ls <= thresholds.inaccuracy.maxScoreLoss && lw <= thresholds.inaccuracy.maxWinrateLoss) return 'inaccuracy';
  if (ls <= thresholds.mistake.maxScoreLoss && lw <= thresholds.mistake.maxWinrateLoss) return 'mistake';
  return 'blunder';
}
