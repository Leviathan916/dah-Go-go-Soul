import type { BoardSize, Color, Point } from '@gosoul/core';

export type TsumegoCategory =
  | 'life_death'
  | 'tesuji'
  | 'endgame'
  | 'capturing_race'
  | 'opening'
  | 'classic';

/**
 * 连续棋力刻度：-30 = 30k, -1 = 1k, 1 = 1d, 9 = 9d（跳过 0）
 */
export type RankNumber = number;

export interface TsumegoCollectionMeta {
  id: string;
  name: string;
  description: string;
  category: TsumegoCategory;
  rankRange: [RankNumber, RankNumber];
  totalCount: number;
  sourceFormat: 'makago-sgf' | 'builtin-sgf' | 'user-sgf';
  /** MakaGO 离线分片路径（按级别/题集按需加载，避免一次性加载 2.6 万题进内存） */
  shardPath?: string;
}

export interface TsumegoNode {
  id: string;
  move: { color: Color; point: Point | null } | null;
  comment: string;
  /** 显式正解叶子或包含正解子树的有效分支 */
  isCorrect: boolean;
  /** 显式正解叶子（到达即判过关） */
  isTerminalSuccess: boolean;
  /** 显式失败分支（到达即判失败） */
  isWrong: boolean;
  children: TsumegoNode[];
}

export interface TsumegoViewport {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface TsumegoProblem {
  id: string;
  collectionId: string;
  title: string;
  rank: RankNumber;
  rankLabel: string;
  category: TsumegoCategory;
  boardSize: BoardSize;
  toPlay: Color;
  setup: { B: Point[]; W: Point[] };
  viewport: TsumegoViewport;
  root: TsumegoNode;
  hint?: string;
  rawSgf?: string;
}

export type ProblemAttemptOutcome = 'solved_first_try' | 'solved_with_retry' | 'failed' | 'skipped';

export interface AttemptRecord {
  problemId: string;
  collectionId: string;
  rank: RankNumber;
  outcome: ProblemAttemptOutcome;
  elapsedMs: number;
  at: number;
}

export interface UserTrainingProfile {
  /** 连续能力分（以 -30..9 映射到 0..3800 区间，每级 100 分） */
  rating: number;
  /** 当前自适应推荐级别（-30..9） */
  currentRank: RankNumber;
  streak: number;
  bestStreak: number;
  attempts: number;
  solved: number;
  perCollection: Record<string, { attempted: number; solved: number }>;
  /** 错题待复习队列（间隔重复） */
  dueReviewIds: string[];
  solvedIds: string[];
  history: AttemptRecord[];
}

export function rankToIndex(rank: RankNumber): number {
  const clamped = Math.max(-30, Math.min(9, Math.round(rank)));
  return clamped < 0 ? clamped + 30 : clamped + 29; // -30 -> 0, -1 -> 29, 1 -> 30, 9 -> 38
}

export function indexToRank(index: number): RankNumber {
  const i = Math.max(0, Math.min(38, Math.round(index)));
  return i <= 29 ? i - 30 : i - 29;
}

export function formatRank(rank: RankNumber): string {
  const r = rank === 0 ? -1 : Math.max(-30, Math.min(9, Math.round(rank)));
  return r < 0 ? `${Math.abs(r)}k` : `${r}d`;
}

export function parseRankLabel(raw: string | undefined, fallback: RankNumber = -10): RankNumber {
  if (!raw) return fallback;
  const s = raw.trim().toLowerCase();
  const kMatch = s.match(/(\d+)\s*(k|kyu|级)/i);
  if (kMatch) {
    const n = Math.max(1, Math.min(30, Number(kMatch[1])));
    return -n;
  }
  const dMatch = s.match(/(\d+)\s*(d|dan|p|段)/i);
  if (dMatch) {
    const n = Math.max(1, Math.min(9, Number(dMatch[1])));
    return n;
  }
  return fallback;
}
