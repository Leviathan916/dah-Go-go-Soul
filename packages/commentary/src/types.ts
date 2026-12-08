/**
 * Go Commentary Engine 的纯 DTO。
 *
 * 本文件禁止 import node:*、@gosoul/engine 运行时或任何 Node 专属 API；
 * plugin-ui 只能 `import type` 这里的类型，运行时通过 RPC JSON 消费。
 */

export type CommentaryTopic =
  | 'OPENING'
  | 'SHAPE'
  | 'TACTICS'
  | 'STRATEGY'
  | 'ENDGAME'
  | 'MISTAKE'
  | 'UNKNOWN';

export type CommentarySeverity = 'BEST' | 'INACCURACY' | 'MISTAKE' | 'BLUNDER' | 'INFO';

export type ConfidenceLevel = 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT_EVIDENCE';

export type CommentaryScope = 'local' | 'global';

export interface CandidateEvidence {
  gtp: string;
  winrateBlack: number;
  scoreLeadBlack: number;
  visits: number;
  pv: string[];
}

export interface EvaluationSnapshot {
  winrateBlack: number;
  scoreLeadBlack: number;
  visits: number;
  rules: string;
  komi: number;
  engineVersion?: string;
  modelId?: string;
  candidates: CandidateEvidence[];
  /** y*w+x；+1 黑、-1 白，缺失表示未请求 ownership */
  ownership?: number[];
}

export interface AnalysisEvidence {
  schemaVersion: 1;
  gameId: string;
  nodeId: string;
  gameRevision: number;
  analysisRevision: number;
  docEpoch?: number;
  boardSize: { w: number; h: number };
  /** 宿主快照戳；Phase 3 的 RPC 应尽量填 */
  stamp?: { bootId: string; docEpoch: number; rev: number };
  moveNumber: number;
  player: 'B' | 'W';
  actualMoveGtp: string;
  recommendedMoveGtp: string | null;
  before?: EvaluationSnapshot;
  after?: EvaluationSnapshot;
  candidates: CandidateEvidence[];
  /** 纯规则盘面语境；不参与数值校验，只用于自然语言表达 */
  boardContext?: { actualRegion: string; actualContext: string; recommendedRegion?: string; recommendedContext?: string };
  ownershipSummary?: { localShift: number; globalBalance: number };
  limitations: string[];
}

export interface CommentaryTask {
  schemaVersion: 1;
  evidence: AnalysisEvidence;
  topic: CommentaryTopic;
  severity: CommentarySeverity;
  facts: string[];
  inferences: string[];
  strategicNotes: string[];
  confidence: ConfidenceLevel;
  limitations: string[];
  openQuestions: string[];
}

export interface CommentaryResult {
  schemaVersion: 1;
  gameId: string;
  nodeId: string;
  moveNumber: number;
  analysisRevision: number;
  docEpoch?: number;
  topic: CommentaryTopic;
  severity: CommentarySeverity;
  actualMove: string;
  recommendedMove: string | null;
  evidenceRef: {
    source: 'KataGo';
    visits: number;
    analysisRevision: number;
    engineVersion?: string;
  };
  explanation: {
    observation: string;
    reasoning: string;
    alternative: string;
    teachingPoint: string;
  };
  scope: CommentaryScope;
  confidence: ConfidenceLevel;
  limitations: string[];
}

export interface EvidenceViolation {
  code: string;
  message: string;
  fatal: boolean;
}

export interface EvidenceValidationResult {
  valid: boolean;
  violations: EvidenceViolation[];
}

export const STANDARD_DISCLAIMER = '基于 KataGo 搜索估算，仅供参考，不代表绝对结论。';
