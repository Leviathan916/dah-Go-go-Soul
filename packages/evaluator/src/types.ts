import type { BoardSize, Color, Evaluation, Move, MovePoint } from '@gosoul/core';

export type GamePhase = 'all' | 'opening' | 'middlegame' | 'endgame' | 'custom';

export interface GamePhaseRange {
  /** 布局结束手数（含），默认 50 */
  openingEnd: number;
  /** 官子开始手数（含），默认 150 */
  endgameStart: number;
  /** 自定义手数区间 [startTurn, endTurn]（含） */
  customRange?: [number, number];
}

export const DEFAULT_PHASE_RANGE: GamePhaseRange = {
  openingEnd: 50,
  endgameStart: 150,
};

export type MoveQualityTier =
  | 'best'
  | 'good'
  | 'normal'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'uncertain';

export interface QualityThresholds {
  best: { maxScoreLoss: number; maxWinrateLoss: number };
  good: { maxScoreLoss: number; maxWinrateLoss: number };
  normal: { maxScoreLoss: number; maxWinrateLoss: number };
  inaccuracy: { maxScoreLoss: number; maxWinrateLoss: number };
  mistake: { maxScoreLoss: number; maxWinrateLoss: number };
  /** 低于该访问数或未收敛时，质量标为 uncertain */
  minVisits: number;
}

export const DEFAULT_QUALITY_THRESHOLDS: QualityThresholds = {
  best: { maxScoreLoss: 0.2, maxWinrateLoss: 0.01 },
  good: { maxScoreLoss: 0.7, maxWinrateLoss: 0.02 },
  normal: { maxScoreLoss: 2.0, maxWinrateLoss: 0.05 },
  inaccuracy: { maxScoreLoss: 4.5, maxWinrateLoss: 0.12 },
  mistake: { maxScoreLoss: 8.0, maxWinrateLoss: 0.25 },
  minVisits: 10,
};

/** 归一化后的单步分析输入（严格绑定同一根局面） */
export interface MoveAnalysisInput {
  nodeId: string;
  turn: number;
  move: Move | null;
  /** 落子前根局面的评估（turn - 1 局面，黑方视角） */
  rootEval?: Evaluation;
  /**
   * 同一根局面下通过 allowMoves 定向补算得到的评估（仅当实战着法未进入 rootEval 候选时使用）。
   * 必须与 rootEval 来自同一根局面与同一规则/贴目配置。
   */
  supplementalEval?: Evaluation;
  /** 显式声明 supplementalEval 是否来自同一根局面 */
  sameRootVerified?: boolean;
}

export interface MoveLossResult {
  nodeId: string;
  turn: number;
  color: Color | null;
  movePoint: MovePoint;
  bestMove: MovePoint;
  /** 行棋方视角的最佳目差 */
  bestScore: number;
  /** 行棋方视角的实战目差 */
  playedScore: number;
  /** 行棋方视角的最佳胜率 0..1 */
  bestWinrate: number;
  /** 行棋方视角的实战胜率 0..1 */
  playedWinrate: number;
  /** 目差损失 >= 0 */
  scoreLoss: number;
  /** 胜率损失 >= 0 */
  winrateLoss: number;
  /** 实战着法在根局面候选中的 1-based 排名；未进候选则为 null */
  candidateRank: number | null;
  /** 实战着法获得的访问数 */
  playedVisits: number;
  /** 根局面总访问数 */
  rootVisits: number;
  /** 信息是否完整可信 */
  reliable: boolean;
  /** 若不可信，说明具体原因 */
  unreliableReason?: string;
  /** 缺失实战手评估时标记需要 allowMoves 补算 */
  needsAllowMoves: boolean;
}

export interface DifficultyMetrics {
  /** Top-5 候选先验概率分布熵（归一化到 0..1） */
  complexityC: number;
  /** 一选与二选之间的目差断崖压力（归一化到 0..1） */
  precisionPressureP: number;
  /** Top-5 候选之间的胜率/目差战术波动（归一化到 0..1） */
  tacticalVolatilityT: number;
  /** 权重是否经过真实标注数据校准；未校准前不得宣称存在客观统一难度量纲 */
  calibrated: false;
}

export interface AgreementStreak {
  color: Color;
  kind: 'top1' | 'good';
  startTurn: number;
  endTurn: number;
  length: number;
}

export interface AgreementMetrics {
  validMoves: number;
  top1Count: number;
  top5Count: number;
  goodOrBetterCount: number;
  top1Rate: number;
  top5Rate: number;
  goodRate: number;
  streaks: AgreementStreak[];
}

export interface BlunderItem {
  nodeId: string;
  turn: number;
  color: Color;
  tier: 'inaccuracy' | 'mistake' | 'blunder';
  movePoint: MovePoint;
  bestMove: MovePoint;
  scoreLoss: number;
  winrateLoss: number;
  suppressed: boolean;
  suppressionReason?: string;
}

export interface PlayerPhaseMetrics {
  totalMoves: number;
  validMoves: number;
  avgScoreLoss: number;
  avgWinrateLoss: number;
  agreement: AgreementMetrics;
  qualityDistribution: Record<MoveQualityTier, number>;
  avgDifficulty: {
    complexityC: number;
    precisionPressureP: number;
    tacticalVolatilityT: number;
    calibrated: false;
  };
}

export interface MoveTimelinePoint {
  nodeId: string;
  turn: number;
  color: Color | null;
  movePoint: MovePoint;
  /** 黑方胜率 0..1 */
  blackWinrate: number;
  /** 黑方领先目数 */
  blackScoreLead: number;
  scoreLoss: number;
  winrateLoss: number;
  tier: MoveQualityTier;
  candidateRank: number | null;
  isTop1: boolean;
  isTop5: boolean;
  isGoodOrBetter: boolean;
  difficulty: DifficultyMetrics;
  needsAllowMoves: boolean;
}

export interface CalibrationSample {
  /** 真实对局库中已知的棋手真实段位（如 "业余 5段"） */
  actualRank: string;
  avgScoreLoss: number;
  goodRate: number;
  top1Rate?: number;
  avgWinrateLoss?: number;
  blunderRate?: number;
  mistakeRate?: number;
  inaccuracyRate?: number;
  bestRate?: number;
  avgComplexity?: number;
  avgPrecisionPressure?: number;
  avgTacticalVolatility?: number;
  effectiveMoves: number;
}

export interface StrengthCalibrationBucket {
  rankRange: string;
  maxAvgScoreLoss: number;
  minGoodRate: number;
  sampleCount: number;
}

export interface StrengthCalibrationProfile {
  calibrated: true;
  corpusName: string;
  sampleCount: number;
  calibratedAt: number;
  buckets: StrengthCalibrationBucket[];
  /** 可选：在桶规则之上的回归模型；样本足够时由 calibrateStrengthProfile 训练 */
  model?: import('./strength-model').StrengthCalibrationModel;
}

export interface StrengthEstimate {
  /** 估计段位区间，有效手 < 30 时固定为 "样本量不足" */
  rankRange: string;
  confidence: 'low' | 'medium' | 'high' | 'insufficient';
  effectiveMoves: number;
  /** 是否经真实对局库校准；未校准时 UI 必须标为 "实验/未校准" */
  calibrated: boolean;
  /** UI 必须直接展示该标签，不得自行伪造权威段位 */
  experimentalLabel: '实验/未校准' | '已校准';
  corpusName?: string;
  basisNote: string;
}

export interface EvaluationPipelineInput {
  gameId: string;
  boardSize: BoardSize;
  rules: string;
  komi: number;
  configHash: string;
  moves: MoveAnalysisInput[];
  phases?: Partial<GamePhaseRange>;
  options?: {
    thresholds?: Partial<QualityThresholds>;
    suppressRepeatedBlunders?: boolean;
    /** 垃圾时间过滤阈值（黑方胜率 > threshold 或 < 1 - threshold 视为胜负已定），默认 0.98 */
    garbageTimeWinrateThreshold?: number;
    /** 可选：真实对局库校准参数；未提供时棋力估计强制标记为 "实验/未校准" */
    calibrationProfile?: StrengthCalibrationProfile;
  };
}

export interface PhaseEvaluationSummary {
  black: PlayerPhaseMetrics;
  white: PlayerPhaseMetrics;
  blunders: BlunderItem[];
}

export interface EvaluationReport {
  gameId: string;
  configHash: string;
  rules: string;
  komi: number;
  boardSize: BoardSize;
  phases: GamePhaseRange;
  byPhase: Record<GamePhase, PhaseEvaluationSummary>;
  timeline: MoveTimelinePoint[];
  strength: {
    black: StrengthEstimate;
    white: StrengthEstimate;
  };
  provenance: {
    evaluatedAt: number;
    totalMoves: number;
    movesNeedingAllowMoves: number[];
    sameRootEnforced: boolean;
  };
}
