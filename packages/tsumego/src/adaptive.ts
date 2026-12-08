import {
  indexToRank,
  rankToIndex,
  type ProblemAttemptOutcome,
  type RankNumber,
  type TsumegoCategory,
  type TsumegoProblem,
  type UserTrainingProfile,
} from './types';

export function createInitialTrainingProfile(initialRank: RankNumber = -12): UserTrainingProfile {
  const idx = rankToIndex(initialRank);
  return {
    rating: idx * 100,
    currentRank: indexToRank(idx),
    streak: 0,
    bestStreak: 0,
    attempts: 0,
    solved: 0,
    perCollection: {},
    dueReviewIds: [],
    solvedIds: [],
    history: [],
  };
}

/**
 * 基于 Elo + 连胜/连错微调的自适应难度引擎：
 * - 一次做对（solved_first_try）按期望概率加分，连续 3 题一次做对可加速升段；
 * - 重试做对（solved_with_retry）小幅巩固；
 * - 做错（failed）降分并加入间隔重复复习队列，连续 2 题失败适当降级保护心流。
 */
export function recordAttempt(
  profile: UserTrainingProfile,
  problem: TsumegoProblem,
  outcome: ProblemAttemptOutcome,
  elapsedMs: number,
  now: number = Date.now(),
): UserTrainingProfile {
  const problemScore = rankToIndex(problem.rank) * 100;
  const expected = 1 / (1 + Math.pow(10, (problemScore - profile.rating) / 400));
  const kFactor = profile.attempts < 20 ? 64 : 40;

  let actual = 0;
  if (outcome === 'solved_first_try') actual = elapsedMs > 0 && elapsedMs < 20_000 ? 1.05 : 1.0;
  else if (outcome === 'solved_with_retry') actual = 0.55;
  else if (outcome === 'failed') actual = 0.0;
  else actual = expected; // skipped 不改变 rating

  const delta = outcome === 'skipped' ? 0 : Math.round(kFactor * (actual - expected));
  let nextRating = Math.max(0, Math.min(3800, profile.rating + delta));

  const nextStreak = outcome === 'solved_first_try'
    ? profile.streak + 1
    : outcome === 'solved_with_retry'
      ? profile.streak
      : 0;

  // 连胜 3 题一次过：额外 +45 推进；连续失败：直接回落半级避免挫败
  if (outcome === 'solved_first_try' && nextStreak > 0 && nextStreak % 3 === 0) {
    nextRating = Math.min(3800, nextRating + 45);
  } else if (outcome === 'failed' && profile.history.slice(-1)[0]?.outcome === 'failed') {
    nextRating = Math.max(0, nextRating - 40);
  }

  const nextRank = indexToRank(Math.round(nextRating / 100));
  const prevCol = profile.perCollection[problem.collectionId] ?? { attempted: 0, solved: 0 };
  const isSolved = outcome === 'solved_first_try' || outcome === 'solved_with_retry';

  const solvedSet = new Set(profile.solvedIds);
  const dueSet = new Set(profile.dueReviewIds);
  if (isSolved) {
    solvedSet.add(problem.id);
    dueSet.delete(problem.id);
  } else if (outcome === 'failed') {
    dueSet.add(problem.id);
  }

  return {
    rating: nextRating,
    currentRank: nextRank,
    streak: nextStreak,
    bestStreak: Math.max(profile.bestStreak, nextStreak),
    attempts: profile.attempts + (outcome === 'skipped' ? 0 : 1),
    solved: profile.solved + (isSolved ? 1 : 0),
    perCollection: {
      ...profile.perCollection,
      [problem.collectionId]: {
        attempted: prevCol.attempted + (outcome === 'skipped' ? 0 : 1),
        solved: prevCol.solved + (isSolved ? 1 : 0),
      },
    },
    dueReviewIds: [...dueSet],
    solvedIds: [...solvedSet],
    history: [
      ...profile.history.slice(-199),
      {
        problemId: problem.id,
        collectionId: problem.collectionId,
        rank: problem.rank,
        outcome,
        elapsedMs,
        at: now,
      },
    ],
  };
}

export interface ProblemFilter {
  collectionId?: string;
  category?: TsumegoCategory;
  targetRank?: RankNumber;
  preferDueReview?: boolean;
}

/**
 * 自适应选题器：
 * 1. 若开启间隔重复且存在待复习错题，每 4 题穿插 1 道待复习错题；
 * 2. 优先从未做过的题中挑选最接近 currentRank（±1 级）的题目；
 * 3. 若当前题集已刷完，则从最久未做的题目中轮换。
 */
export function selectNextProblem(
  problems: TsumegoProblem[],
  profile: UserTrainingProfile,
  filter: ProblemFilter = {},
): TsumegoProblem | null {
  const pool = problems.filter((p) => {
    if (filter.collectionId && filter.collectionId !== 'all' && p.collectionId !== filter.collectionId) return false;
    if (filter.category && p.category !== filter.category) return false;
    return true;
  });
  if (pool.length === 0) return null;

  const lastId = profile.history[profile.history.length - 1]?.problemId;
  const recentIds = new Set(profile.history.slice(-5).map((h) => h.problemId));
  const solvedSet = new Set(profile.solvedIds);

  if ((filter.preferDueReview ?? true) && profile.dueReviewIds.length > 0 && profile.attempts % 4 === 3) {
    const due = pool.find((p) => profile.dueReviewIds.includes(p.id) && p.id !== lastId);
    if (due) return due;
  }

  const targetIdx = rankToIndex(filter.targetRank ?? profile.currentRank);
  const scoreCandidate = (p: TsumegoProblem): number => {
    const dist = Math.abs(rankToIndex(p.rank) - targetIdx);
    const solvedPenalty = solvedSet.has(p.id) ? 100 : 0;
    const recentPenalty = recentIds.has(p.id) ? 40 : 0;
    const samePenalty = p.id === lastId ? 200 : 0;
    return dist * 10 + solvedPenalty + recentPenalty + samePenalty;
  };

  let best = pool[0]!;
  let bestScore = scoreCandidate(best);
  for (let i = 1; i < pool.length; i++) {
    const cand = pool[i]!;
    const sc = scoreCandidate(cand);
    if (sc < bestScore) {
      best = cand;
      bestScore = sc;
    }
  }
  return best;
}
