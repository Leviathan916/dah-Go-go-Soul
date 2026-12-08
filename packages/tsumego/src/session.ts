import {
  Game,
  opposite,
  samePoint,
  type Color,
  type GameSnapshot,
  type Point,
} from '@gosoul/core';
import type { ProblemAttemptOutcome, TsumegoNode, TsumegoProblem } from './types';

export type SessionStatus = 'playing' | 'solved' | 'wrong';

export interface PlayStepResult {
  accepted: boolean;
  reason?: string;
  status: SessionStatus;
  comment: string;
  opponentMove?: Point | null;
  outcome?: ProblemAttemptOutcome;
}

/**
 * 死活题交互执行引擎：
 * - 基于 @gosoul/core 的真实围棋规则（气、提子、劫、禁自杀）校验落子合法性；
 * - 对照题目解答树判断正解 / 错着，并自动走出对手应手；
 * - 支持重做、悔棋、提示（正解第一手坐标）。
 */
export class TsumegoSession {
  readonly problem: TsumegoProblem;
  private game: Game;
  private nodeStack: TsumegoNode[];
  private status: SessionStatus = 'playing';
  private attemptsOnCurrent = 0;
  private startedAt: number;
  private lastComment = '';

  constructor(problem: TsumegoProblem, now: number = Date.now()) {
    this.problem = problem;
    this.startedAt = now;
    this.game = this.buildInitialGame(problem);
    this.nodeStack = [problem.root];
    this.lastComment = problem.root.comment || `${problem.toPlay === 'B' ? '黑先' : '白先'} · ${problem.rankLabel}`;
  }

  private buildInitialGame(problem: TsumegoProblem): Game {
    const cols = 'abcdefghijklmnopqrs';
    const toSgf = (p: Point): string => `${cols[p.x] ?? 'a'}${cols[p.y] ?? 'a'}`;
    const ab = problem.setup.B.map((p) => `[${toSgf(p)}]`).join('');
    const aw = problem.setup.W.map((p) => `[${toSgf(p)}]`).join('');
    const sgf = `(;GM[1]FF[4]SZ[${problem.boardSize.w}]PL[${problem.toPlay}]${ab ? `AB${ab}` : ''}${aw ? `AW${aw}` : ''})`;
    return Game.fromSgf(sgf, { mode: 'lenient' });
  }

  getSnapshot(): GameSnapshot {
    return this.game.getSnapshot();
  }

  getStatus(): SessionStatus {
    return this.status;
  }

  getComment(): string {
    return this.lastComment;
  }

  getAttempts(): number {
    return this.attemptsOnCurrent;
  }

  getElapsedMs(now: number = Date.now()): number {
    return Math.max(0, now - this.startedAt);
  }

  getHintPoint(): Point | null {
    const cur = this.nodeStack[this.nodeStack.length - 1]!;
    const best = cur.children.find((c) => c.isCorrect && c.move?.point);
    return best?.move?.point ?? null;
  }

  retry(now: number = Date.now()): void {
    this.game = this.buildInitialGame(this.problem);
    this.nodeStack = [this.problem.root];
    this.status = 'playing';
    this.attemptsOnCurrent++;
    this.startedAt = now;
    this.lastComment = this.problem.root.comment || '已重置，请重新思考';
  }

  playMove(point: Point): PlayStepResult {
    if (this.status !== 'playing') {
      return { accepted: false, reason: '本题已结束，请点重做或下一题', status: this.status, comment: this.lastComment };
    }

    // 1. 严格围棋规则校验（占点、劫、自杀）
    const outcome = this.game.play(point);
    if (!outcome.ok) {
      return {
        accepted: false,
        reason: outcome.reason === 'occupied' ? '该处已有子' : outcome.reason === 'ko' ? '打劫禁着' : '非法落子',
        status: this.status,
        comment: this.lastComment,
      };
    }

    const curNode = this.nodeStack[this.nodeStack.length - 1]!;
    const playerColor: Color = this.problem.toPlay;
    const matched = curNode.children.find(
      (c) => c.move && c.move.color === playerColor && samePoint(c.move.point, point),
    );

    // 2. 题库解答树未收录该着法 → 判为错着
    if (!matched) {
      this.status = 'wrong';
      this.attemptsOnCurrent++;
      this.lastComment = '未在正解变化中（错着），可点击重做再试。';
      return {
        accepted: true,
        status: 'wrong',
        comment: this.lastComment,
        outcome: 'failed',
      };
    }

    this.nodeStack.push(matched);

    // 3. 命中显式失败分支
    if (matched.isWrong && matched.children.length === 0) {
      this.status = 'wrong';
      this.attemptsOnCurrent++;
      this.lastComment = matched.comment || '该变化失败，请重做。';
      return { accepted: true, status: 'wrong', comment: this.lastComment, outcome: 'failed' };
    }

    // 4. 命中叶子正解
    if (matched.isTerminalSuccess || (matched.isCorrect && matched.children.length === 0)) {
      this.status = 'solved';
      const attOutcome: ProblemAttemptOutcome = this.attemptsOnCurrent === 0 ? 'solved_first_try' : 'solved_with_retry';
      this.lastComment = matched.comment || '正解！做题成功。';
      return { accepted: true, status: 'solved', comment: this.lastComment, outcome: attOutcome };
    }

    // 5. 自动走出对手应手（优先选正解延续分支中对手最强应对，或失败分支中的反击）
    const oppColor = opposite(playerColor);
    const reply = matched.children.find((c) => c.move && c.move.color === oppColor) ?? matched.children[0];
    if (!reply || !reply.move?.point) {
      this.status = matched.isCorrect ? 'solved' : 'wrong';
      this.lastComment = matched.comment || (this.status === 'solved' ? '正解！' : '变化失败');
      return {
        accepted: true,
        status: this.status,
        comment: this.lastComment,
        outcome: this.status === 'solved'
          ? (this.attemptsOnCurrent === 0 ? 'solved_first_try' : 'solved_with_retry')
          : 'failed',
      };
    }

    this.game.play(reply.move.point);
    this.nodeStack.push(reply);

    if (reply.isWrong || !reply.isCorrect) {
      if (reply.children.length === 0) {
        this.status = 'wrong';
        this.attemptsOnCurrent++;
        this.lastComment = reply.comment || '对手反击成立，本题失败。';
        return {
          accepted: true,
          status: 'wrong',
          comment: this.lastComment,
          opponentMove: reply.move.point,
          outcome: 'failed',
        };
      }
    }

    if (reply.isTerminalSuccess || (reply.isCorrect && reply.children.length === 0)) {
      this.status = 'solved';
      const attOutcome: ProblemAttemptOutcome = this.attemptsOnCurrent === 0 ? 'solved_first_try' : 'solved_with_retry';
      this.lastComment = reply.comment || '正解！做题成功。';
      return {
        accepted: true,
        status: 'solved',
        comment: this.lastComment,
        opponentMove: reply.move.point,
        outcome: attOutcome,
      };
    }

    this.lastComment = reply.comment || matched.comment || '请继续寻找下一手';
    return {
      accepted: true,
      status: 'playing',
      comment: this.lastComment,
      opponentMove: reply.move.point,
    };
  }
}
