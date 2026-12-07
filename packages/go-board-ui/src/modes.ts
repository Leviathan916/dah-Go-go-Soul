import { samePoint, type Candidate, type Color, type Evaluation, type Game, type MovePoint, type Move } from '@dsh-go/go-core';

export type Mode = 'review' | 'research' | 'kifu';
export const MODES: Mode[] = ['review', 'research', 'kifu'];
export const MODE_LABELS: Record<Mode, string> = { review: '复盘模式', research: '研究模式', kifu: '打谱模式' };

export interface ModeBehavior {
  /** 棋盘上是否显示 AI 候选热力圆 */
  showCandidates: boolean;
  /** 是否允许在棋盘上落子（研究：创建分支；打谱：作为“猜下一手”） */
  allowPlay: boolean;
  /** 导航/落子后是否请求引擎分析当前局面 */
  autoAnalyze: boolean;
  /** 是否显示胜率曲线和失误列表 */
  showChart: boolean;
  /** 复盘：显示关键手列表/前后对比面板 */
  showReviewPanel: boolean;
  /** 研究：允许分支重命名、删除 */
  allowBranchEdit: boolean;
  /** 打谱：猜棋前不展示任何 AI 数值 */
  hideAiUntilGuess: boolean;
  defaultOwnership: boolean;
  defaultMoveNumbers: 'off' | 'last' | 'all';
}

export const MODE_BEHAVIOR: Record<Mode, ModeBehavior> = {
  review:   { showCandidates: true,  allowPlay: false, autoAnalyze: true,  showChart: true,  showReviewPanel: true,  allowBranchEdit: false, hideAiUntilGuess: false, defaultOwnership: false, defaultMoveNumbers: 'last' },
  research: { showCandidates: true,  allowPlay: true,  autoAnalyze: true,  showChart: true,  showReviewPanel: false, allowBranchEdit: true,  hideAiUntilGuess: false, defaultOwnership: true,  defaultMoveNumbers: 'last' },
  kifu:     { showCandidates: false, allowPlay: true,  autoAnalyze: false, showChart: false, showReviewPanel: false, allowBranchEdit: false, hideAiUntilGuess: true,  defaultOwnership: false, defaultMoveNumbers: 'all' },
};

export interface GuessResult {
  correct: boolean;
  actual: Move;
  guess: MovePoint;
  /** 猜的点在 AI 候选中的名次（1 起；无评估或不在候选内则 undefined） */
  guessAiRank?: number;
  /** 实战着法在 AI 候选中的名次 */
  actualAiRank?: number;
  /** 猜的点比 AI 最佳点多亏的目数（行棋方视角，仅当它在候选内） */
  guessLoss?: number;
}

export interface GuessStats { attempts: number; correct: number; streak: number; bestStreak: number; aiTop3: number }

/**
 * 猜棋需要的窄接口：本地 Game 与远端 RemoteGame 都能实现。
 * `Game` 本身也满足它之外的形态，这里用适配函数统一。
 */
export interface GuessContext {
  readonly current: { id: string; children: Array<{ move: Move | null }> };
  next(variation?: number): boolean;
  evaluation(): Evaluation | undefined;
}

/** 把本地 Game 适配成 GuessContext（保持既有 `new KifuGuessSession(game)` 用法不变） */
export function gameGuessContext(game: Game): GuessContext {
  return {
    get current() { return game.current; },
    next: (variation?: number) => game.next(variation),
    evaluation: () => game.evalCache.get(game.current.id),
  };
}

type GuessBoard = GuessContext | Game;

/**
 * 打谱 / 猜下一手：用户点一个点，与棋谱当前主线的下一手比较。
 * 猜对自动前进；猜错留在原地（可再猜，或 reveal() 看答案）。若已有 KataGo 评估，会给出该点的 AI 名次。
 */
export class KifuGuessSession {
  stats: GuessStats = { attempts: 0, correct: 0, streak: 0, bestStreak: 0, aiTop3: 0 };
  /** 最近一次猜测的反馈（猜棋前为 null，面板不得提前展示 AI 信息） */
  lastResult: GuessResult | null = null;
  constructor(private readonly board: GuessBoard) {}

  private ctx(): GuessContext {
    return typeof (this.board as GuessContext).evaluation === 'function'
      ? this.board as GuessContext
      : gameGuessContext(this.board as Game);
  }

  expected(): Move | null { return this.ctx().current.children[0]?.move ?? null; }

  private rank(cands: Candidate[] | undefined, p: MovePoint): number | undefined {
    const i = cands?.findIndex((c) => samePoint(c.move, p)) ?? -1;
    return i >= 0 ? i + 1 : undefined;
  }

  guess(point: MovePoint): GuessResult | null {
    const ctx = this.ctx();
    const actual = this.expected();
    if (!actual) return null;
    const ev = ctx.evaluation();
    const toPlay: Color = actual.color;
    const s = toPlay === 'B' ? 1 : -1;
    const correct = samePoint(actual.point, point);
    const guessRank = this.rank(ev?.candidates, point);
    const result: GuessResult = {
      correct, actual, guess: point, guessAiRank: guessRank, actualAiRank: this.rank(ev?.candidates, actual.point),
      guessLoss: guessRank && ev ? Math.max(0, s * ev.candidates[0]!.scoreLead - s * ev.candidates[guessRank - 1]!.scoreLead) : undefined,
    };
    this.lastResult = result;
    const st = this.stats;
    st.attempts++;
    if (guessRank && guessRank <= 3) st.aiTop3++;
    if (correct) {
      st.correct++; st.streak++; st.bestStreak = Math.max(st.bestStreak, st.streak);
      ctx.next(0);
    } else st.streak = 0;
    return result;
  }

  /** 放弃本手：看答案并前进（不计入连对） */
  reveal(): Move | null {
    const m = this.expected();
    if (m) { this.stats.streak = 0; this.ctx().next(0); }
    return m;
  }

  reset(): void {
    this.stats = { attempts: 0, correct: 0, streak: 0, bestStreak: 0, aiTop3: 0 };
    this.lastResult = null;
  }
}
