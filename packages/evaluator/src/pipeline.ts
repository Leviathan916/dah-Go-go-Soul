import type { Color } from '@gosoul/core';
import { computeAgreementMetrics } from './agreement-tracker';
import { extractBlunders } from './blunder-filter';
import { computeDifficultyMetrics } from './difficulty-model';
import { calculateMoveLoss } from './loss-calculator';
import { classifyMoveQuality, mergeThresholds } from './quality-classifier';
import { estimateStrength } from './strength-estimator';
import {
  DEFAULT_PHASE_RANGE,
  type EvaluationPipelineInput,
  type EvaluationReport,
  type GamePhase,
  type GamePhaseRange,
  type MoveLossResult,
  type MoveQualityTier,
  type MoveTimelinePoint,
  type PhaseEvaluationSummary,
  type PlayerPhaseMetrics,
} from './types';

function emptyDistribution(): Record<MoveQualityTier, number> {
  return {
    best: 0,
    good: 0,
    normal: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
    uncertain: 0,
  };
}

function summarizePlayerPhase(points: MoveTimelinePoint[], color: Color): PlayerPhaseMetrics {
  const dist = emptyDistribution();
  let totalMoves = 0;
  let validMoves = 0;
  let sumScoreLoss = 0;
  let sumWinrateLoss = 0;
  let sumC = 0;
  let sumP = 0;
  let sumT = 0;

  for (const pt of points) {
    if (pt.color !== color) continue;
    totalMoves++;
    dist[pt.tier]++;
    if (pt.tier !== 'uncertain') {
      validMoves++;
      sumScoreLoss += pt.scoreLoss;
      sumWinrateLoss += pt.winrateLoss;
      sumC += pt.difficulty.complexityC;
      sumP += pt.difficulty.precisionPressureP;
      sumT += pt.difficulty.tacticalVolatilityT;
    }
  }

  return {
    totalMoves,
    validMoves,
    avgScoreLoss: validMoves > 0 ? sumScoreLoss / validMoves : 0,
    avgWinrateLoss: validMoves > 0 ? sumWinrateLoss / validMoves : 0,
    agreement: computeAgreementMetrics(points, color),
    qualityDistribution: dist,
    avgDifficulty: {
      complexityC: validMoves > 0 ? sumC / validMoves : 0,
      precisionPressureP: validMoves > 0 ? sumP / validMoves : 0,
      tacticalVolatilityT: validMoves > 0 ? sumT / validMoves : 0,
      calibrated: false,
    },
  };
}

function inPhase(turn: number, phase: GamePhase, range: GamePhaseRange): boolean {
  switch (phase) {
    case 'all': return true;
    case 'opening': return turn <= range.openingEnd;
    case 'middlegame': return turn > range.openingEnd && turn < range.endgameStart;
    case 'endgame': return turn >= range.endgameStart;
    case 'custom': {
      if (!range.customRange) return false;
      const [s, e] = range.customRange;
      return turn >= s && turn <= e;
    }
  }
}

export function evaluateGame(input: EvaluationPipelineInput): EvaluationReport {
  const phases: GamePhaseRange = {
    openingEnd: input.phases?.openingEnd ?? DEFAULT_PHASE_RANGE.openingEnd,
    endgameStart: input.phases?.endgameStart ?? DEFAULT_PHASE_RANGE.endgameStart,
    customRange: input.phases?.customRange,
  };
  const thresholds = mergeThresholds(input.options?.thresholds);
  const suppressRepeated = input.options?.suppressRepeatedBlunders ?? true;
  const garbageThreshold = input.options?.garbageTimeWinrateThreshold ?? 0.98;
  const calibrationProfile = input.options?.calibrationProfile;

  const evaluatedEntries: Array<{ loss: MoveLossResult; tier: MoveQualityTier; point: MoveTimelinePoint }> = [];
  const movesNeedingAllowMoves: number[] = [];

  for (const m of input.moves) {
    const loss = calculateMoveLoss(m, thresholds.minVisits);
    const tier = classifyMoveQuality(loss, thresholds);
    const difficulty = computeDifficultyMetrics(m.rootEval);
    if (loss.needsAllowMoves) movesNeedingAllowMoves.push(m.turn);

    const blackWinrate = loss.color
      ? (loss.color === 'B' ? loss.playedWinrate : 1 - loss.playedWinrate)
      : (m.rootEval?.winrate ?? 0.5);
    const blackScoreLead = loss.color
      ? (loss.color === 'B' ? loss.playedScore : -loss.playedScore)
      : (m.rootEval?.scoreLead ?? 0);

    const point: MoveTimelinePoint = {
      nodeId: loss.nodeId,
      turn: loss.turn,
      color: loss.color,
      movePoint: loss.movePoint,
      blackWinrate,
      blackScoreLead,
      scoreLoss: loss.scoreLoss,
      winrateLoss: loss.winrateLoss,
      tier,
      candidateRank: loss.candidateRank,
      isTop1: loss.reliable && loss.candidateRank === 1,
      isTop5: loss.reliable && loss.candidateRank !== null && loss.candidateRank <= 5,
      isGoodOrBetter: tier === 'best' || tier === 'good',
      difficulty,
      needsAllowMoves: loss.needsAllowMoves,
    };

    evaluatedEntries.push({ loss, tier, point });
  }

  const timeline = evaluatedEntries.map((e) => e.point);
  const phaseKeys: GamePhase[] = ['all', 'opening', 'middlegame', 'endgame', 'custom'];
  const byPhase = {} as Record<GamePhase, PhaseEvaluationSummary>;

  for (const phase of phaseKeys) {
    const filtered = evaluatedEntries.filter((e) => inPhase(e.point.turn, phase, phases));
    const pts = filtered.map((e) => e.point);
    byPhase[phase] = {
      black: summarizePlayerPhase(pts, 'B'),
      white: summarizePlayerPhase(pts, 'W'),
      blunders: extractBlunders(filtered, suppressRepeated),
    };
  }

  return {
    gameId: input.gameId,
    configHash: input.configHash,
    rules: input.rules,
    komi: input.komi,
    boardSize: input.boardSize,
    phases,
    byPhase,
    timeline,
    strength: {
      black: estimateStrength(timeline, 'B', garbageThreshold, calibrationProfile),
      white: estimateStrength(timeline, 'W', garbageThreshold, calibrationProfile),
    },
    provenance: {
      evaluatedAt: Date.now(),
      totalMoves: input.moves.length,
      movesNeedingAllowMoves,
      sameRootEnforced: evaluatedEntries.every((e) => e.loss.unreliableReason !== 'root-mismatch' && e.loss.unreliableReason !== 'root-player-mismatch'),
    },
  };
}
