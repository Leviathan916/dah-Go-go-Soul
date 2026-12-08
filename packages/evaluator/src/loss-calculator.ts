import { samePoint, type Candidate, type Color, type Evaluation } from '@gosoul/core';
import type { MoveAnalysisInput, MoveLossResult } from './types';

function toMoverScore(scoreLeadBlack: number, mover: Color): number {
  return mover === 'B' ? scoreLeadBlack : -scoreLeadBlack;
}

function toMoverWinrate(winrateBlack: number, mover: Color): number {
  return mover === 'B' ? winrateBlack : 1 - winrateBlack;
}

function sameEvalConfig(a: Evaluation, b: Evaluation): boolean {
  return (
    a.size.w === b.size.w &&
    a.size.h === b.size.h &&
    a.metadata.rules === b.metadata.rules &&
    a.metadata.komi === b.metadata.komi &&
    a.toPlay === b.toPlay
  );
}

function findCandidate(ev: Evaluation, movePoint: MoveAnalysisInput['move'] extends infer M ? M extends { point: infer P } ? P : never : never): { candidate: Candidate; rank: number } | undefined {
  for (let i = 0; i < ev.candidates.length; i++) {
    const c = ev.candidates[i]!;
    if (samePoint(c.move, movePoint)) {
      return { candidate: c, rank: i + 1 };
    }
  }
  return undefined;
}

/**
 * 严格同根局面逐手损失计算：
 * - Sb/Wb 与 Sa/Wa 必须来自同一根局面（落子前的 rootEval，或其同根 allowMoves 补算 supplementalEval）。
 * - 绝不将“后置子节点估值”与“前置根节点估值”直接相减。
 */
export function calculateMoveLoss(input: MoveAnalysisInput, minVisits = 10): MoveLossResult {
  const { nodeId, turn, move, rootEval, supplementalEval, sameRootVerified } = input;
  if (!move) {
    return {
      nodeId, turn, color: null, movePoint: null, bestMove: null,
      bestScore: 0, playedScore: 0, bestWinrate: 0.5, playedWinrate: 0.5,
      scoreLoss: 0, winrateLoss: 0, candidateRank: null,
      playedVisits: 0, rootVisits: rootEval?.visits ?? 0,
      reliable: false, unreliableReason: 'missing-move', needsAllowMoves: false,
    };
  }

  const mover = move.color;
  if (!rootEval) {
    return {
      nodeId, turn, color: mover, movePoint: move.point, bestMove: null,
      bestScore: 0, playedScore: 0, bestWinrate: 0.5, playedWinrate: 0.5,
      scoreLoss: 0, winrateLoss: 0, candidateRank: null,
      playedVisits: 0, rootVisits: 0,
      reliable: false, unreliableReason: 'missing-root-eval', needsAllowMoves: true,
    };
  }

  if (rootEval.toPlay !== mover) {
    return {
      nodeId, turn, color: mover, movePoint: move.point, bestMove: rootEval.candidates[0]?.move ?? null,
      bestScore: 0, playedScore: 0, bestWinrate: 0.5, playedWinrate: 0.5,
      scoreLoss: 0, winrateLoss: 0, candidateRank: null,
      playedVisits: 0, rootVisits: rootEval.visits,
      reliable: false, unreliableReason: 'root-player-mismatch', needsAllowMoves: false,
    };
  }

  const topCand = rootEval.candidates[0];
  const bestMove = topCand?.move ?? null;
  const bestScore = toMoverScore(topCand?.scoreLead ?? rootEval.scoreLead, mover);
  const bestWinrate = toMoverWinrate(topCand?.winrate ?? rootEval.winrate, mover);

  // 1. 优先在根局面候选中查找实战着法
  const directMatch = findCandidate(rootEval, move.point);
  if (directMatch) {
    const { candidate, rank } = directMatch;
    const playedScore = toMoverScore(candidate.scoreLead, mover);
    const playedWinrate = toMoverWinrate(candidate.winrate, mover);
    const scoreLoss = Math.max(0, bestScore - playedScore);
    const winrateLoss = Math.max(0, bestWinrate - playedWinrate);
    const lowVisits = !rootEval.isFinal || rootEval.visits < minVisits || candidate.visits < minVisits;

    return {
      nodeId, turn, color: mover, movePoint: move.point, bestMove,
      bestScore, playedScore, bestWinrate, playedWinrate,
      scoreLoss, winrateLoss, candidateRank: rank,
      playedVisits: candidate.visits, rootVisits: rootEval.visits,
      reliable: !lowVisits,
      unreliableReason: lowVisits ? 'low-visits-or-partial' : undefined,
      needsAllowMoves: false,
    };
  }

  // 2. 实战着法不在根局面 Top-N 候选中：仅当提供同根 allowMoves 补算评估时才可计算
  if (supplementalEval) {
    if (sameRootVerified !== true || !sameEvalConfig(rootEval, supplementalEval)) {
      return {
        nodeId, turn, color: mover, movePoint: move.point, bestMove,
        bestScore, playedScore: bestScore, bestWinrate, playedWinrate: bestWinrate,
        scoreLoss: 0, winrateLoss: 0, candidateRank: null,
        playedVisits: 0, rootVisits: rootEval.visits,
        reliable: false, unreliableReason: 'root-mismatch', needsAllowMoves: true,
      };
    }
    const supMatch = findCandidate(supplementalEval, move.point);
    const playedScore = toMoverScore(supMatch?.candidate.scoreLead ?? supplementalEval.scoreLead, mover);
    const playedWinrate = toMoverWinrate(supMatch?.candidate.winrate ?? supplementalEval.winrate, mover);
    const playedVisits = supMatch?.candidate.visits ?? supplementalEval.visits;
    const scoreLoss = Math.max(0, bestScore - playedScore);
    const winrateLoss = Math.max(0, bestWinrate - playedWinrate);
    const lowVisits = !supplementalEval.isFinal || playedVisits < minVisits;

    return {
      nodeId, turn, color: mover, movePoint: move.point, bestMove,
      bestScore, playedScore, bestWinrate, playedWinrate,
      scoreLoss, winrateLoss, candidateRank: null,
      playedVisits, rootVisits: rootEval.visits,
      reliable: !lowVisits,
      unreliableReason: lowVisits ? 'low-visits-or-partial' : undefined,
      needsAllowMoves: false,
    };
  }

  // 3. 缺实战手评估且未补算：明确标记需要 allowMoves，绝不用后置子节点相减
  return {
    nodeId, turn, color: mover, movePoint: move.point, bestMove,
    bestScore, playedScore: bestScore, bestWinrate, playedWinrate: bestWinrate,
    scoreLoss: 0, winrateLoss: 0, candidateRank: null,
    playedVisits: 0, rootVisits: rootEval.visits,
    reliable: false, unreliableReason: 'missing-played-move', needsAllowMoves: true,
  };
}
