import { classifyMoveQuality, type MoveQualityTier } from '@gosoul/evaluator';
import type {
  AnalysisEvidence,
  CommentarySeverity,
  CommentaryTopic,
  ConfidenceLevel,
} from './types';

export type CommentaryPhase = 'opening' | 'middlegame' | 'endgame';

export interface MoveIssueInput {
  evidence: AnalysisEvidence;
  /** 可由 EvaluationReport 传入；不传则尝试从 evidence 候选计算 */
  scoreLoss?: number;
  winrateLoss?: number;
  reliable?: boolean;
  /** 报告已判定的六档；传入时保留报告结论，避免用本地阈值重新降级 */
  tier?: MoveQualityTier;
  phase?: CommentaryPhase;
  minVisits?: number;
}

export interface MoveIssueResult {
  topic: CommentaryTopic;
  severity: CommentarySeverity;
  confidence: ConfidenceLevel;
  scoreLoss: number | null;
  winrateLoss: number | null;
  tier: MoveQualityTier | 'unknown';
  reasons: string[];
  limitations: string[];
}

export interface EvidenceLoss {
  scoreLoss: number;
  winrateLoss: number;
  reliable: boolean;
  reason?: string;
}

const tierSeverity = (tier: MoveQualityTier): CommentarySeverity => {
  switch (tier) {
    case 'best': return 'BEST';
    case 'good': return 'BEST';
    case 'normal': return 'INFO';
    case 'inaccuracy': return 'INACCURACY';
    case 'mistake': return 'MISTAKE';
    case 'blunder': return 'BLUNDER';
    case 'uncertain': return 'INFO';
  }
};

const phaseOf = (moveNumber: number, phase?: CommentaryPhase): CommentaryPhase => {
  if (phase) return phase;
  if (moveNumber <= 40) return 'opening';
  if (moveNumber >= 150) return 'endgame';
  return 'middlegame';
};

/**
 * 只用同一落子前根局面的候选计算损失；不把 after 与 before 直接相减。
 * 实战手不在候选列表时明确返回 unreliable，而不是把它当 0 损失。
 */
export function computeEvidenceLoss(evidence: AnalysisEvidence): EvidenceLoss {
  const before = evidence.before;
  if (!before || before.candidates.length === 0) {
    return { scoreLoss: 0, winrateLoss: 0, reliable: false, reason: 'missing-before-candidates' };
  }
  const best = before.candidates[0]!;
  const actual = before.candidates.find((c) => c.gtp === evidence.actualMoveGtp);
  if (!actual) {
    return { scoreLoss: 0, winrateLoss: 0, reliable: false, reason: 'actual-move-not-in-candidates' };
  }
  const sign = evidence.player === 'B' ? 1 : -1;
  const scoreLoss = Math.max(0, sign * (best.scoreLeadBlack - actual.scoreLeadBlack));
  const bestWr = evidence.player === 'B' ? best.winrateBlack : 1 - best.winrateBlack;
  const actualWr = evidence.player === 'B' ? actual.winrateBlack : 1 - actual.winrateBlack;
  const winrateLoss = Math.max(0, bestWr - actualWr);
  const minVisits = 10;
  const reliable = before.visits >= minVisits && actual.visits >= minVisits;
  return { scoreLoss, winrateLoss, reliable, ...(reliable ? {} : { reason: 'low-visits' }) };
}

/**
 * 语义分类：复用六档损失，不自己重定义阈值。
 * 只在证据足够时给出 TACTICS/SHAPE/STRATEGY；否则返回 UNKNOWN。
 */
export function classifyMoveIssue(input: MoveIssueInput): MoveIssueResult {
  const { evidence } = input;
  const loss = input.scoreLoss !== undefined && input.winrateLoss !== undefined
    ? { scoreLoss: input.scoreLoss, winrateLoss: input.winrateLoss, reliable: input.reliable ?? true }
    : computeEvidenceLoss(evidence);

  const tier = !loss.reliable
    ? 'unknown' as const
    : input.tier && input.tier !== 'uncertain'
      ? input.tier
      : classifyMoveQuality({ scoreLoss: loss.scoreLoss, winrateLoss: loss.winrateLoss, reliable: true });
  const severity = tier === 'unknown' ? 'INFO' : tierSeverity(tier);
  const phase = phaseOf(evidence.moveNumber, input.phase);
  const limitations = [...evidence.limitations];

  if (!loss.reliable) {
    limitations.push(`候选损失不可靠：${loss.reason ?? 'unknown'}`);
    return {
      topic: 'UNKNOWN',
      severity: 'INFO',
      confidence: 'INSUFFICIENT_EVIDENCE',
      scoreLoss: null,
      winrateLoss: null,
      tier: 'unknown',
      reasons: ['缺少同根候选或访问数不足，不能可靠分类。'],
      limitations,
    };
  }

  // 只映射可从证据直接支持的主题；不把“目差下降”强行说成棋形/战略。
  const topic: CommentaryTopic =
    tier === 'blunder' || tier === 'mistake' ? 'MISTAKE' :
    phase === 'opening' ? 'OPENING' :
    phase === 'endgame' ? 'ENDGAME' :
    'UNKNOWN';

  const beforeVisits = evidence.before?.visits ?? 0;
  const afterVisits = evidence.after?.visits ?? 0;
  const confidence: ConfidenceLevel =
    beforeVisits >= 100 && afterVisits >= 100 ? 'HIGH' :
    beforeVisits >= 30 ? 'MEDIUM' : 'LOW';

  const reasons: string[] = [
    `同根候选损失约 ${loss.scoreLoss.toFixed(1)} 目、胜率 ${(loss.winrateLoss * 100).toFixed(1)}%。`,
  ];
  if (tier === 'blunder' || tier === 'mistake') reasons.push('损失超过失误阈值，但这只说明量级，不自动等同于棋形/战术结论。');

  return {
    topic,
    severity,
    confidence,
    scoreLoss: loss.scoreLoss,
    winrateLoss: loss.winrateLoss,
    tier,
    reasons,
    limitations,
  };
}
