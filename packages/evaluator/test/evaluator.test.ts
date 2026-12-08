import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Game, type Candidate, type Color, type Evaluation, type MovePoint } from '@gosoul/core';
import {
  calculateMoveLoss,
  classifyMoveQuality,
  computeDifficultyMetrics,
  estimateStrength,
  evaluateGame,
  buildMoveInputsFromGame,
  HumanSlManager,
  type HumanSlModelBackend,
  type MoveAnalysisInput,
} from '../src/index';

function makeCandidate(move: MovePoint, gtp: string, order: number, winrate: number, scoreLead: number, prior = 0.2, visits = 500): Candidate {
  return { move, gtp, order, visits, winrate, scoreLead, prior, pv: [move] };
}

function makeEval(toPlay: Color, candidates: Candidate[], opts: { visits?: number; isFinal?: boolean; komi?: number; rules?: string } = {}): Evaluation {
  const top = candidates[0];
  return {
    turn: 0,
    toPlay,
    visits: opts.visits ?? 1000,
    winrate: top?.winrate ?? 0.5,
    scoreLead: top?.scoreLead ?? 0,
    candidates,
    isFinal: opts.isFinal ?? true,
    size: { w: 19, h: 19 },
    metadata: {
      perspective: 'BLACK',
      scoreUnit: 'points',
      winrateUnit: 'fraction',
      rules: opts.rules ?? 'chinese',
      komi: opts.komi ?? 7.5,
      isFinal: opts.isFinal ?? true,
      visits: opts.visits ?? 1000,
      analyzedAt: 1700000000000,
    },
  };
}

describe('@gosoul/evaluator', () => {
  it('enforces same-root calculation and flags missing played move for allowMoves', () => {
    const rootEval = makeEval('B', [
      makeCandidate({ x: 3, y: 3 }, 'D16', 0, 0.55, 1.5),
      makeCandidate({ x: 15, y: 3 }, 'Q16', 1, 0.53, 0.8),
    ]);

    // Case 1: played move not in candidates and no supplementalEval -> needsAllowMoves = true, uncertain
    const missing = calculateMoveLoss({
      nodeId: 'n1',
      turn: 1,
      move: { color: 'B', point: { x: 9, y: 9 } },
      rootEval,
    });
    assert.equal(missing.reliable, false);
    assert.equal(missing.needsAllowMoves, true);
    assert.equal(missing.unreliableReason, 'missing-played-move');
    assert.equal(classifyMoveQuality(missing), 'uncertain');

    // Case 2: mismatched root (e.g. different komi) -> rejected
    const badSup = makeEval('B', [makeCandidate({ x: 9, y: 9 }, 'K10', 0, 0.42, -3.5)], { komi: 6.5 });
    const rejected = calculateMoveLoss({
      nodeId: 'n1',
      turn: 1,
      move: { color: 'B', point: { x: 9, y: 9 } },
      rootEval,
      supplementalEval: badSup,
      sameRootVerified: true,
    });
    assert.equal(rejected.reliable, false);
    assert.equal(rejected.unreliableReason, 'root-mismatch');

    // Case 3: valid same-root allowMoves supplemental eval -> accurate loss
    const goodSup = makeEval('B', [makeCandidate({ x: 9, y: 9 }, 'K10', 0, 0.42, -3.5)], { komi: 7.5 });
    const ok = calculateMoveLoss({
      nodeId: 'n1',
      turn: 1,
      move: { color: 'B', point: { x: 9, y: 9 } },
      rootEval,
      supplementalEval: goodSup,
      sameRootVerified: true,
    });
    assert.equal(ok.reliable, true);
    assert.equal(ok.needsAllowMoves, false);
    assert.ok(Math.abs(ok.scoreLoss - 5.0) < 1e-6);
    assert.ok(Math.abs(ok.winrateLoss - 0.13) < 1e-6);
    assert.equal(classifyMoveQuality(ok), 'mistake');
  });

  it('rejects supplemental eval without explicit same-root proof and marks low visits uncertain', () => {
    const rootEval = makeEval('B', [
      makeCandidate({ x: 3, y: 3 }, 'D16', 0, 0.55, 1.5, 0.2, 500),
      makeCandidate({ x: 15, y: 3 }, 'Q16', 1, 0.53, 0.8, 0.2, 4),
    ]);
    const unproven = calculateMoveLoss({
      nodeId: 'n1', turn: 1, move: { color: 'B', point: { x: 9, y: 9 } }, rootEval,
      supplementalEval: makeEval('B', [makeCandidate({ x: 9, y: 9 }, 'K10', 0, 0.53, 0.8)]),
    });
    assert.equal(unproven.reliable, false);
    assert.equal(unproven.needsAllowMoves, true);

    const lowVisits = calculateMoveLoss({
      nodeId: 'n1', turn: 1, move: { color: 'B', point: { x: 15, y: 3 } }, rootEval,
    });
    assert.equal(lowVisits.reliable, false);
    assert.equal(lowVisits.unreliableReason, 'low-visits-or-partial');
    assert.equal(classifyMoveQuality(lowVisits), 'uncertain');
  });

  it('classifies all 6 quality tiers and uncertain accurately', () => {
    assert.equal(classifyMoveQuality({ scoreLoss: 0.2, winrateLoss: 0.01, reliable: true }), 'best');
    assert.equal(classifyMoveQuality({ scoreLoss: 0.7, winrateLoss: 0.02, reliable: true }), 'good');
    assert.equal(classifyMoveQuality({ scoreLoss: 2.0, winrateLoss: 0.05, reliable: true }), 'normal');
    assert.equal(classifyMoveQuality({ scoreLoss: 4.5, winrateLoss: 0.12, reliable: true }), 'inaccuracy');
    assert.equal(classifyMoveQuality({ scoreLoss: 8.0, winrateLoss: 0.25, reliable: true }), 'mistake');
    assert.equal(classifyMoveQuality({ scoreLoss: 8.1, winrateLoss: 0.10, reliable: true }), 'blunder');
    assert.equal(classifyMoveQuality({ scoreLoss: 1.0, winrateLoss: 0.26, reliable: true }), 'blunder');
    assert.equal(classifyMoveQuality({ scoreLoss: 0.0, winrateLoss: 0.0, reliable: false }), 'uncertain');
  });

  it('computes raw uncalibrated difficulty metrics', () => {
    const ev = makeEval('B', [
      makeCandidate({ x: 3, y: 3 }, 'D16', 0, 0.60, 4.0, 0.50),
      makeCandidate({ x: 15, y: 3 }, 'Q16', 1, 0.45, -1.0, 0.30),
      makeCandidate({ x: 15, y: 15 }, 'Q4', 2, 0.40, -2.0, 0.20),
    ]);
    const diff = computeDifficultyMetrics(ev);
    assert.equal(diff.calibrated, false);
    assert.ok(diff.complexityC > 0 && diff.complexityC <= 1);
    assert.ok(diff.precisionPressureP > 0.7);
    assert.ok(diff.tacticalVolatilityT > 0);
  });

  it('suppresses repeated blunders in local sequence and returns insufficient strength below 30 effective moves', () => {
    const moves: MoveAnalysisInput[] = [];
    for (let t = 1; t <= 10; t++) {
      const color: Color = t % 2 === 1 ? 'B' : 'W';
      const isBlack = color === 'B';
      const rootEval = makeEval(color, [
        makeCandidate({ x: 3, y: 3 }, 'D16', 0, 0.55, 2.0, 0.6),
        makeCandidate({ x: 4, y: 4 }, 'E15', 1, isBlack ? 0.25 : 0.85, isBlack ? -8.0 : 12.0, 0.1),
      ]);
      // Black plays two consecutive local blunders at turn 1 and turn 3 (x=4, y=4)
      const playedPt = isBlack && (t === 1 || t === 3) ? { x: 4, y: 4 } : { x: 3, y: 3 };
      moves.push({
        nodeId: `n${t}`,
        turn: t,
        move: { color, point: playedPt },
        rootEval,
      });
    }

    const report = evaluateGame({
      gameId: 'g1',
      boardSize: { w: 19, h: 19 },
      rules: 'chinese',
      komi: 7.5,
      configHash: 'cfg-1',
      moves,
      phases: { openingEnd: 4, endgameStart: 8, customRange: [2, 6] },
      options: { suppressRepeatedBlunders: true },
    });

    assert.equal(report.strength.black.rankRange, '样本量不足');
    assert.equal(report.strength.black.confidence, 'insufficient');
    assert.equal(report.byPhase.all.black.qualityDistribution.blunder, 2);
    // Turn 3 blunder is local (same point, <= 6 turns after turn 1) -> suppressed
    const blunders = report.byPhase.all.blunders;
    assert.equal(blunders.length, 2);
    assert.equal(blunders[0]!.suppressed, false);
    assert.equal(blunders[1]!.suppressed, true);
    assert.equal(blunders[1]!.suppressionReason, 'repeated-local-sequence');
    // Phase slicing check
    assert.equal(report.byPhase.custom.black.totalMoves + report.byPhase.custom.white.totalMoves, 5);
  });

  it('filters garbage time (>98% / <2%) and outputs rank range when >= 30 effective moves', () => {
    const timeline = [];
    // 32 valid effective moves for B, plus 10 garbage-time moves at 99% winrate
    for (let i = 1; i <= 42; i++) {
      const isGarbage = i > 32;
      timeline.push({
        nodeId: `n${i}`,
        turn: i * 2 - 1,
        color: 'B' as const,
        movePoint: { x: 3, y: 3 },
        blackWinrate: isGarbage ? 0.995 : 0.55,
        blackScoreLead: isGarbage ? 35 : 1.5,
        scoreLoss: isGarbage ? 6.0 : 0.4,
        winrateLoss: 0.01,
        tier: isGarbage ? ('mistake' as const) : ('good' as const),
        candidateRank: isGarbage ? 4 : 1,
        isTop1: !isGarbage,
        isTop5: true,
        isGoodOrBetter: !isGarbage,
        difficulty: { complexityC: 0.5, precisionPressureP: 0.3, tacticalVolatilityT: 0.2, calibrated: false as const },
        needsAllowMoves: false,
      });
    }

    const est = estimateStrength(timeline, 'B', 0.98);
    assert.equal(est.effectiveMoves, 32);
    assert.equal(est.confidence, 'low');
    assert.equal(est.calibrated, false);
    assert.equal(est.experimentalLabel, '实验/未校准');
    assert.notEqual(est.rankRange, '样本量不足');
    assert.match(est.basisNote, /32 手有效局面/);
  });
});


describe('adapter and human SL', () => {
  it('builds same-root move inputs from a Game line', () => {
    const game = Game.create({ size: { w: 19, h: 19 }, komi: 7.5 });
    assert.equal(game.play({ x: 3, y: 3 }).ok, true);
    assert.equal(game.play({ x: 15, y: 3 }).ok, true);
    const inputs = buildMoveInputsFromGame(game);
    assert.equal(inputs.length, 2);
    assert.equal(inputs[0]!.turn, 1);
    assert.equal(inputs[0]!.move?.color, 'B');
    assert.equal(inputs[1]!.move?.color, 'W');
    assert.equal(inputs[0]!.rootEval, undefined);
    assert.equal(inputs[0]!.sameRootVerified, undefined);
  });

  it('human SL is on-demand, memory-gated and hot-unloaded on mobile', async () => {
    let loaded = false;
    const backend: HumanSlModelBackend = {
      load: async () => { loaded = true; },
      unload: async () => { loaded = false; },
      isLoaded: () => loaded,
    };
    const denied = new HumanSlManager(backend, { modelPath: '/model.bin', mobileMode: true, getFreeMemMb: () => 100 });
    assert.deepEqual(await denied.loadOnDemand(), { allowed: false, reason: 'insufficient-memory' });
    assert.equal(denied.isLoaded, false);

    const manager = new HumanSlManager(backend, { modelPath: '/model.bin', mobileMode: true, getFreeMemMb: () => 2048 });
    assert.deepEqual(await manager.loadOnDemand(), { allowed: true });
    assert.equal(manager.isLoaded, true);
    await manager.releaseAfterUse();
    assert.equal(manager.isLoaded, false);
  });
});
