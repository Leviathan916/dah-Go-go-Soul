import { describe, it } from 'node:test';
import { trainStrengthModel, predictRankOrdinal } from '../src/strength-model';
import assert from 'node:assert/strict';
import type { Candidate, Color, Evaluation, MovePoint, PositionSpec } from '@gosoul/core';
import {
  analyzeHumanSlLikeness,
  calibrateStrengthProfile,
  computeHumanSlLogLikelihood,
  rankOrdinal,
  createNodeKataGoHumanSlBackend,
  type HumanSlAnalyzeEngine,
  type StartableStoppableEngine,
} from '../src/node';

function makeEval(toPlay: Color, candidates: Candidate[]): Evaluation {
  return {
    turn: 0,
    toPlay,
    visits: 10,
    winrate: 0.5,
    scoreLead: 0,
    candidates,
    isFinal: true,
    size: { w: 19, h: 19 },
    metadata: {
      perspective: 'BLACK',
      scoreUnit: 'points',
      winrateUnit: 'fraction',
      rules: 'chinese',
      komi: 7.5,
      isFinal: true,
      visits: 10,
      analyzedAt: 1700000000000,
    },
  };
}

describe('@gosoul/evaluator v4 Node KataGoProcessControl & Human SL likeness', () => {
  it('EngineFactoryKataGoProcessControl manages start/stop and model switching', async () => {
    let state = 'stopped';
    const created: string[] = [];
    const { control, backend } = createNodeKataGoHumanSlBackend((modelPath) => {
      created.push(modelPath);
      const eng: StartableStoppableEngine = {
        get state() { return state; },
        async start() { state = 'ready'; },
        async stop() { state = 'stopped'; },
      };
      return eng;
    });

    assert.equal(backend.isLoaded(), false);
    await backend.load('/models/human-a.bin.gz');
    assert.equal(backend.isLoaded(), true);
    assert.equal(control.isRunningWithModel('/models/human-a.bin.gz'), true);

    await backend.load('/models/human-b.bin.gz');
    assert.deepEqual(created, ['/models/human-a.bin.gz', '/models/human-b.bin.gz']);
    assert.equal(control.isRunningWithModel('/models/human-b.bin.gz'), true);

    await backend.unload();
    assert.equal(backend.isLoaded(), false);
  });

  it('computes Human SL log-likelihood and selects closest profile', async () => {
    const spec: PositionSpec = {
      size: { w: 19, h: 19 },
      komi: 7.5,
      rules: 'chinese',
      initialStones: [],
      initialPlayer: 'B',
      moves: Array.from({ length: 10 }, (_, i) => ({
        color: (i % 2 === 0 ? 'B' : 'W') as Color,
        point: { x: 3, y: 3 } as MovePoint,
      })),
      nodeIds: Array.from({ length: 11 }, (_, i) => `n${i}`),
    };

    const mockSlEngine: HumanSlAnalyzeEngine = {
      async analyze(subSpec, opts) {
        const profile = opts?.overrideSettings?.humanSLProfile;
        const prior = profile === 'rank_5d' ? 0.45 : 0.05;
        const toPlay: Color = subSpec.moves.length % 2 === 0 ? 'B' : 'W';
        return makeEval(toPlay, [
          { move: { x: 3, y: 3 }, gtp: 'D16', order: 0, visits: 10, winrate: 0.5, scoreLead: 0, prior, pv: [{ x: 3, y: 3 }] },
        ]);
      },
    };

    const report = await analyzeHumanSlLikeness({
      engine: mockSlEngine,
      spec,
      turns: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
      profiles: ['rank_1k', 'rank_5d'],
    });

    assert.equal(report.closestProfile, 'rank_5d');
    assert.equal(report.sampleCount, 10);
    assert.equal(report.confidence, 'low');

    const ll = computeHumanSlLogLikelihood([
      { move: { color: 'B', point: { x: 3, y: 3 } }, eval: makeEval('B', [{ move: { x: 3, y: 3 }, gtp: 'D16', order: 0, visits: 1, winrate: 0.5, scoreLead: 0, prior: 0.5, pv: [] }]) },
    ], 'rank_5d');
    assert.ok(Math.abs(ll.avgLogLikelihood - Math.log(0.5)) < 1e-6);
  });
});


describe('calibration guard', () => {
  it('refuses toy corpora below the minimum sample count', () => {
    assert.throws(
      () => calibrateStrengthProfile('toy', [{ actualRank: '5d', avgScoreLoss: 1, goodRate: 0.5, effectiveMoves: 40 }], Date.now(), 30),
      /低于最低要求 30/,
    );
  });
});


describe('rank ordering for calibrated buckets', () => {
  it('orders d/k ranks from strongest to weakest', () => {
    assert.ok(rankOrdinal('8d') > rankOrdinal('5d'));
    assert.ok(rankOrdinal('1d') > rankOrdinal('1k'));
    assert.ok(rankOrdinal('1k') > rankOrdinal('5k'));
    assert.ok(rankOrdinal('5k') > rankOrdinal('18k'));
  });
});


describe('monotonic calibration', () => {
  it('clamps noisy higher-rank buckets to the weaker threshold', () => {
    const samples = [
      ...Array.from({ length: 15 }, () => ({ actualRank: '5d', avgScoreLoss: 3, goodRate: 0.4, effectiveMoves: 50 })),
      ...Array.from({ length: 15 }, () => ({ actualRank: '8d', avgScoreLoss: 4, goodRate: 0.6, effectiveMoves: 50 })),
    ];
    const profile = calibrateStrengthProfile('synthetic', samples, Date.now(), 30);
    const five = profile.buckets.find((b) => b.rankRange === '5d')!;
    const eight = profile.buckets.find((b) => b.rankRange === '8d')!;
    assert.ok(eight.maxAvgScoreLoss <= five.maxAvgScoreLoss, 'higher rank must not require a larger loss threshold');
  });
});

describe('learned strength model', () => {
  it('fits a rank-ordered corpus and exposes validation metrics', () => {
    const samples = Array.from({ length: 30 }, (_, i) => {
      const rank = i < 10 ? '5k' : i < 20 ? '2d' : '8d';
      return {
        actualRank: rank,
        avgScoreLoss: rank === '5k' ? 5 : rank === '2d' ? 3 : 1.5,
        goodRate: rank === '5k' ? 0.35 : rank === '2d' ? 0.5 : 0.65,
        top1Rate: rank === '5k' ? 0.2 : rank === '2d' ? 0.4 : 0.6,
        avgWinrateLoss: 0.02,
        effectiveMoves: 60,
      };
    });
    const model = trainStrengthModel(samples, (r) => (r.includes('k') ? 18 - Number.parseInt(r, 10) : 18 + Number.parseInt(r, 10)));
    assert.ok(model);
    assert.ok(model!.validation.mae < 1.5);
    assert.ok(model!.validation.withinOne > 0.8);
    const weak = predictRankOrdinal(model!, samples[0]!);
    const strong = predictRankOrdinal(model!, samples[29]!);
    assert.ok(strong > weak + 8);
  });
});
