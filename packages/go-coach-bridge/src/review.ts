import { samePoint, type Color, type Evaluation, type Move, type PositionSpec } from '@dsh-go/go-core';

/** 单手损失（目）阈值 */
export const THRESHOLDS = { inaccuracy: 1, mistake: 3, blunder: 6 } as const;
export type Severity = 'ok' | 'inaccuracy' | 'mistake' | 'blunder';
export type EducationalImportance = 'low' | 'medium' | 'high' | 'unknown';

export const SEVERITY_LABEL: Record<Severity, string> = {
  ok: '正常', inaccuracy: '小失误', mistake: '失误', blunder: '恶手',
};

export const classify = (lossScore: number): Severity =>
  lossScore >= THRESHOLDS.blunder ? 'blunder' : lossScore >= THRESHOLDS.mistake ? 'mistake' : lossScore >= THRESHOLDS.inaccuracy ? 'inaccuracy' : 'ok';

/**
 * 教学重要性的规则阈值。不是“棋力评分”，只是把可验证的信号映射成区间；
 * 每一条证据都会记录在 MoveQuality.evidence 里，便于教练引用和事后核对。
 */
export const QUALITY_RULES = {
  winrateHigh: 0.10,
  winrateMedium: 0.04,
  scoreHigh: 5,
  scoreMedium: 3,
  rankHigh: 5,
  rankMedium: 3,
  bestGapHigh: 5,
  bestGapMedium: 2,
  territoryHigh: 8,
  territoryMedium: 2,
  territoryRadius: 3,
  territoryMinOwnership: 0.25,
} as const;

export type EvidenceCode =
  | 'score-loss' | 'winrate-loss' | 'candidate-rank' | 'best-gap'
  | 'lead-flip' | 'territory-flip' | 'decided' | 'missing-candidates';

export interface MoveQualityEvidence {
  code: EvidenceCode;
  detail: string;
  value: number;
}

/**
 * 单手质量的拆分维度（整改手册任务 6.1）。
 * - scoreLoss / winrateLoss / decided 是原始事实；
 * - severityByScore 只按目差分级；
 * - educationalImportance 由可验证信号（目差、胜率、候选点排名/差距、先手权转换、
 *   局部领地翻转）规则化得出；缺少候选点数据时明确给 unknown，不硬猜。
 */
export interface MoveQuality {
  scoreLoss: number;
  winrateLoss: number;
  decided: boolean;
  severityByScore: Severity;
  educationalImportance: EducationalImportance;
  evidence: MoveQualityEvidence[];
}

export interface MoveLoss {
  /** 1 起的手序号（相对 spec 起点） */
  moveNumber: number;
  color: Color;
  move: Move;
  /** 下这手之后，本方比下之前少了多少目（>=0，行棋方视角） */
  lossScore: number;
  /** 本方胜率下降量（0..1） */
  lossWinrate: number;
  moverScoreBefore: number;
  moverScoreAfter: number;
  moverWinrateBefore: number;
  moverWinrateAfter: number;
  /** 胜负已定（之前之后都是一边倒），此时目差损失意义不大 */
  decided: boolean;
  severity: Severity;
  /** 拆分后的质量维度（任务 6.1） */
  quality: MoveQuality;
}

/** 关键手：MoveLoss + 入选原因（任务 6.2：每个关键手必须记录为什么被选中） */
export interface KeyMove extends MoveLoss {
  reasons: string[];
  /** 命中的信号数量，仅用于同档排序，不代表棋力/教学价值评分 */
  signalCount: number;
}

const sgn = (c: Color) => (c === 'B' ? 1 : -1);
const moverWr = (c: Color, blackWr: number) => (c === 'B' ? blackWr : 1 - blackWr);
const r1 = (v: number) => Math.round(v * 10) / 10;
const pct = (v: number) => Math.round(v * 1000) / 10;

/** 实战着在候选点中的排名（1 起）与最佳点差距；无候选数据时返回 undefined。 */
function candidateSignals(before: Evaluation, move: Move, color: Color): { rank?: number; bestGap?: number; total: number } {
  const total = before.candidates.length;
  if (total === 0) return { total };
  const index = before.candidates.findIndex((c) => samePoint(c.move, move.point));
  if (index < 0) return { total };
  const rank = index + 1;
  const best = before.candidates[0]!;
  const played = before.candidates[index]!;
  const bestGap = Math.max(0, sgn(color) * (best.scoreLead - played.scoreLead));
  return { rank, bestGap, total };
}

/** 局部领地翻转量（权重 = 翻转两侧较小置信度）；没有 ownership 时返回 0。 */
function territoryFlipNear(before: Evaluation, after: Evaluation, move: Move): number {
  const ob = before.ownership, oa = after.ownership;
  if (!ob || !oa || !move.point) return 0;
  const size = before.size;
  if (ob.length !== size.w * size.h || oa.length !== size.w * size.h) return 0;
  const radius = QUALITY_RULES.territoryRadius;
  let weight = 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = move.point.x + dx, y = move.point.y + dy;
      if (x < 0 || y < 0 || x >= size.w || y >= size.h) continue;
      const i = y * size.w + x;
      const a = ob[i]!, b = oa[i]!;
      if (a * b < 0 && Math.min(Math.abs(a), Math.abs(b)) >= QUALITY_RULES.territoryMinOwnership) {
        weight += Math.min(Math.abs(a), Math.abs(b));
      }
    }
  }
  return Math.round(weight * 100) / 100;
}

function buildQuality(
  lossScore: number, lossWinrate: number, decided: boolean,
  signals: { rank?: number; bestGap?: number }, leadFlipped: boolean, territoryFlip: number, hasCandidates: boolean,
): MoveQuality {
  const evidence: MoveQualityEvidence[] = [];
  if (decided) evidence.push({ code: 'decided', detail: '胜负已定，目差损失不影响结果', value: 1 });
  if (lossScore >= THRESHOLDS.inaccuracy) {
    evidence.push({ code: 'score-loss', detail: `目差损失 ${r1(lossScore)} 目`, value: r1(lossScore) });
  }
  if (lossWinrate >= 0.01) {
    evidence.push({ code: 'winrate-loss', detail: `胜率下降 ${pct(lossWinrate)}%`, value: lossWinrate });
  }
  if (signals.rank !== undefined && signals.rank > 1) {
    evidence.push({ code: 'candidate-rank', detail: `实战着不在 AI 首选（第 ${signals.rank} 名）`, value: signals.rank });
  }
  if (signals.bestGap !== undefined && signals.bestGap >= QUALITY_RULES.bestGapMedium) {
    evidence.push({ code: 'best-gap', detail: `与 AI 最佳点相差 ${r1(signals.bestGap)} 目`, value: r1(signals.bestGap) });
  }
  if (leadFlipped) evidence.push({ code: 'lead-flip', detail: '胜率跨过 50%（先手权/胜负方向转换）', value: 1 });
  if (territoryFlip >= 0.5) evidence.push({ code: 'territory-flip', detail: `局部领地翻转 ${r1(territoryFlip)} 点`, value: territoryFlip });
  if (!hasCandidates) evidence.push({ code: 'missing-candidates', detail: '缺少候选点数据，无法判断候选点差异', value: 0 });

  let educationalImportance: EducationalImportance;
  if (decided) educationalImportance = 'low';
  else if (!hasCandidates) educationalImportance = 'unknown';
  else if (
    lossWinrate >= QUALITY_RULES.winrateHigh ||
    (signals.bestGap ?? 0) >= QUALITY_RULES.bestGapHigh ||
    territoryFlip >= QUALITY_RULES.territoryHigh ||
    (leadFlipped && lossWinrate >= QUALITY_RULES.winrateMedium) ||
    ((signals.rank ?? 0) >= QUALITY_RULES.rankHigh && (signals.bestGap ?? 0) >= QUALITY_RULES.bestGapMedium)
  ) educationalImportance = 'high';
  else if (
    lossWinrate >= QUALITY_RULES.winrateMedium ||
    lossScore >= QUALITY_RULES.scoreMedium ||
    (signals.rank ?? 0) >= QUALITY_RULES.rankMedium ||
    territoryFlip >= QUALITY_RULES.territoryMedium ||
    leadFlipped
  ) educationalImportance = 'medium';
  else educationalImportance = 'low';

  return {
    scoreLoss: lossScore, winrateLoss: lossWinrate, decided,
    severityByScore: decided ? 'ok' : classify(lossScore),
    educationalImportance,
    evidence,
  };
}

export function computeLoss(spec: PositionSpec, moveNumber: number, before: Evaluation, after: Evaluation): MoveLoss {
  const move = spec.moves[moveNumber - 1]!;
  const c = move.color;
  const sb = sgn(c) * before.scoreLead, sa = sgn(c) * after.scoreLead;
  const wb = moverWr(c, before.winrate), wa = moverWr(c, after.winrate);
  const decided = (wb > 0.97 && wa > 0.9) || (wb < 0.03 && wa < 0.1);
  const lossScore = Math.max(0, sb - sa);
  const lossWinrate = Math.max(0, wb - wa);
  const leadFlipped = (wb - 0.5) * (wa - 0.5) < 0;
  const signals = candidateSignals(before, move, c);
  const territoryFlip = territoryFlipNear(before, after, move);
  const quality = buildQuality(lossScore, lossWinrate, decided, signals, leadFlipped, territoryFlip, signals.total > 0);

  return {
    moveNumber, color: c, move, lossScore, lossWinrate,
    moverScoreBefore: sb, moverScoreAfter: sa, moverWinrateBefore: wb, moverWinrateAfter: wa,
    decided, severity: quality.severityByScore, quality,
  };
}

/** evals[k] = 第 k 手之后的局面评估（k=0 为起点）；缺失的相邻对会被跳过 */
export function computeLosses(spec: PositionSpec, evals: (Evaluation | undefined)[]): MoveLoss[] {
  const out: MoveLoss[] = [];
  for (let k = 1; k <= spec.moves.length; k++) {
    const b = evals[k - 1], a = evals[k];
    if (b && a) out.push(computeLoss(spec, k, b, a));
  }
  return out;
}

export interface SideStats {
  moves: number;
  avgLoss: number;
  inaccuracies: number;
  mistakes: number;
  blunders: number;
}

export function summarizeSides(losses: MoveLoss[]): Record<Color, SideStats> {
  const mk = (c: Color): SideStats => {
    const ls = losses.filter((l) => l.color === c);
    const n = ls.length;
    const sum = ls.reduce((s, l) => s + (l.decided ? 0 : l.lossScore), 0);
    const count = (s: Severity) => ls.filter((l) => l.severity === s).length;
    return { moves: n, avgLoss: n ? Math.round((sum / n) * 100) / 100 : 0, inaccuracies: count('inaccuracy'), mistakes: count('mistake'), blunders: count('blunder') };
  };
  return { B: mk('B'), W: mk('W') };
}

const IMPORTANCE_ORDER: Record<EducationalImportance, number> = { high: 3, medium: 2, low: 1, unknown: 0 };

/** 把质量维度翻译成入选原因（人类可读，按证据顺序）。 */
export function keyMoveReasons(l: MoveLoss): string[] {
  const reasons: string[] = [];
  for (const ev of l.quality.evidence) {
    if (ev.code === 'decided' || ev.code === 'missing-candidates') continue;
    reasons.push(ev.detail);
  }
  return reasons;
}

/**
 * 选出关键手（任务 6.2）：多信号筛选，而不是只看目差。
 * 排序依据（从主到次）：教学重要性档位 → 胜率损失 → 目差损失 → 命中信号数 → 手数。
 * 每个关键手都保留 reasons，说明为什么入选；胜负已定的手默认跳过。
 */
export function pickKeyMoves(losses: MoveLoss[], opts: { count: number; side?: Color; includeDecided?: boolean; minLoss?: number }): KeyMove[] {
  return losses
    .filter((l) => (!opts.side || l.color === opts.side) && (opts.includeDecided || !l.decided) && l.lossScore >= (opts.minLoss ?? 0.3))
    .map((l) => {
      const reasons = keyMoveReasons(l);
      return { ...l, reasons, signalCount: reasons.length };
    })
    .sort((a, b) =>
      IMPORTANCE_ORDER[b.quality.educationalImportance] - IMPORTANCE_ORDER[a.quality.educationalImportance] ||
      b.lossWinrate - a.lossWinrate ||
      b.lossScore - a.lossScore ||
      b.signalCount - a.signalCount ||
      a.moveNumber - b.moveNumber,
    )
    .slice(0, opts.count);
}
