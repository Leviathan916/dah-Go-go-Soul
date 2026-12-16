import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '@gosoul/core';
import type { AnalysisEngine } from '@gosoul/engine';
import type { EvaluationReport, MoveTimelinePoint } from '@gosoul/evaluator';
import {
  buildCoachReviewView,
  buildCoachUiPayload,
  createGoCoachTools,
} from '../src/index';

function makeTimelinePoint(turn: number, overrides: Partial<MoveTimelinePoint> = {}): MoveTimelinePoint {
  return {
    nodeId: `n${turn}`,
    turn,
    color: turn % 2 === 1 ? 'B' : 'W',
    movePoint: { x: 3, y: 3 },
    blackWinrate: 0.52,
    blackScoreLead: 0.8,
    scoreLoss: 0.2,
    winrateLoss: 0.005,
    tier: 'best',
    candidateRank: 1,
    isTop1: true,
    isTop5: true,
    isGoodOrBetter: true,
    difficulty: { complexityC: 0.4, precisionPressureP: 0.2, tacticalVolatilityT: 0.1, calibrated: false },
    needsAllowMoves: false,
    ...overrides,
  };
}

function makeSampleReport(timeline: MoveTimelinePoint[], movesNeedingAllowMoves: number[] = []): EvaluationReport {
  const emptyPlayer = {
    totalMoves: Math.ceil(timeline.length / 2),
    validMoves: Math.ceil(timeline.length / 2),
    avgScoreLoss: 1.25,
    avgWinrateLoss: 0.04,
    agreement: { validMoves: 15, top1Count: 7, top5Count: 12, goodOrBetterCount: 10, top1Rate: 0.467, top5Rate: 0.8, goodRate: 0.667, streaks: [] },
    qualityDistribution: { best: 6, good: 4, normal: 3, inaccuracy: 0, mistake: 0, blunder: 2, uncertain: 0 },
    avgDifficulty: { complexityC: 0.4, precisionPressureP: 0.3, tacticalVolatilityT: 0.2, calibrated: false as const },
  };
  return {
    gameId: 'sample-game-32',
    configHash: 'cfg-hash-1',
    rules: 'chinese',
    komi: 7.5,
    boardSize: { w: 19, h: 19 },
    phases: { openingEnd: 12, endgameStart: 25 },
    byPhase: {
      all: { black: emptyPlayer, white: emptyPlayer, blunders: [] },
      opening: { black: emptyPlayer, white: emptyPlayer, blunders: [] },
      middlegame: { black: emptyPlayer, white: emptyPlayer, blunders: [] },
      endgame: { black: emptyPlayer, white: emptyPlayer, blunders: [] },
      custom: { black: emptyPlayer, white: emptyPlayer, blunders: [] },
    },
    timeline,
    strength: {
      black: {
        rankRange: '业余 5段 – 6段',
        confidence: 'low',
        effectiveMoves: 30,
        calibrated: false,
        experimentalLabel: '实验/未校准',
        basisNote: '[实验/未校准] 基于 30 手有效局面',
      },
      white: {
        rankRange: '样本量不足',
        confidence: 'insufficient',
        effectiveMoves: 15,
        calibrated: false,
        experimentalLabel: '实验/未校准',
        basisNote: '[实验/未校准] 有效手数 15 手',
      },
    },
    provenance: {
      evaluatedAt: 1700000000000,
      totalMoves: timeline.length,
      movesNeedingAllowMoves,
      sameRootEnforced: true,
    },
  };
}

describe('@gosoul/coach report-evidence & review_evaluation_report tool', () => {
  it('builds CoachReviewView strictly from EvaluationReport fields without recalculating', () => {
    const timeline = Array.from({ length: 32 }, (_, i) => makeTimelinePoint(i + 1));
    // Two blunders and one missing-candidate uncertain move
    timeline[9] = makeTimelinePoint(10, {
      color: 'W',
      movePoint: { x: 15, y: 3 },
      tier: 'blunder',
      scoreLoss: 9.4,
      winrateLoss: 0.31,
      candidateRank: 6,
      isTop1: false,
      isTop5: false,
      isGoodOrBetter: false,
    });
    timeline[19] = makeTimelinePoint(20, {
      color: 'W',
      movePoint: { x: 15, y: 15 },
      tier: 'blunder',
      scoreLoss: 11.2,
      winrateLoss: 0.35,
      candidateRank: 8,
      isTop1: false,
      isTop5: false,
      isGoodOrBetter: false,
    });
    timeline[26] = makeTimelinePoint(27, {
      color: 'B',
      movePoint: { x: 0, y: 18 },
      tier: 'uncertain',
      scoreLoss: 0,
      winrateLoss: 0,
      candidateRank: null,
      isTop1: false,
      isTop5: false,
      isGoodOrBetter: false,
      needsAllowMoves: true,
    });

    const report = makeSampleReport(timeline, [27]);
    const view = buildCoachReviewView(report, { maxKeyMoves: 5 });

    assert.equal(view.keyMoves.length, 3);
    assert.equal(view.keyMoves[0]!.moveNumber, 10);
    assert.equal(view.keyMoves[0]!.scoreLoss, 9.4);
    assert.equal(view.keyMoves[0]!.move, 'Q16');
    assert.equal(view.keyMoves[0]!.evidence[1]!.field, 'timeline[9].scoreLoss');
    assert.equal(view.keyMoves[0]!.evidence[1]!.value, 9.4);

    // Missing candidate move -> uncertain=true & limitations explains it
    const m27 = view.keyMoves.find((k) => k.moveNumber === 27)!;
    assert.equal(m27.uncertain, true);
    assert.ok(view.limitations.some((l) => l.includes('缺少定向分析')));

    // Strength badge stays 实验/未校准
    assert.equal(view.strength.black.badge, '实验/未校准');
    assert.equal(view.strength.white.badge, '实验/未校准');

    const ui = buildCoachUiPayload(view);
    assert.ok(ui.paragraphs.length >= 3 && ui.paragraphs.length <= 6);
    assert.equal(ui.keyMoveCards.length, 3);
    assert.ok(!ui.paragraphs.join('\n').includes('死了') && !ui.paragraphs.join('\n').includes('活了'));
  });

  it('handles empty timeline safely without throwing or inventing keyMoves', () => {
    const empty = makeSampleReport([]);
    const view = buildCoachReviewView(empty);
    assert.equal(view.keyMoves.length, 0);
    assert.ok(view.limitations.some((l) => l.includes('未包含着法时间线')));
  });

  it('review_evaluation_report tool validates arguments and never calls engine', async () => {
    let engineCalled = false;
    const dummyEngine: AnalysisEngine = {
      state: 'stopped',
      async analyze() { engineCalled = true; throw new Error('should not call engine'); },
      async analyzeTurns() { engineCalled = true; throw new Error('should not call engine'); },
    };
    const tools = createGoCoachTools({ game: Game.create(), engine: dummyEngine });

    const invalid = await tools.call('review_evaluation_report', { report: { bad: true } });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.equal(invalid.error.code, 'INVALID_ARGUMENTS');

    const timeline = Array.from({ length: 30 }, (_, i) => makeTimelinePoint(i + 1));
    timeline[4] = makeTimelinePoint(5, { tier: 'mistake', scoreLoss: 5.5, winrateLoss: 0.16, isTop1: false, isGoodOrBetter: false });
    const valid = await tools.call('review_evaluation_report', { report: makeSampleReport(timeline), maxKeyMoves: 3 });
    assert.equal(valid.ok, true);
    assert.equal(engineCalled, false);
    if (valid.ok) {
      assert.ok(typeof valid.data.text === 'string');
      assert.ok(Array.isArray(valid.data.caveats));
    }
  });
});
