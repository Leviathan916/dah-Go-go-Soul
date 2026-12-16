import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Game, type Candidate, type Color, type Evaluation, type MovePoint } from '@gosoul/core';
import { KataGoEngine } from '@gosoul/engine';
import { createGoCoachTools } from '@gosoul/coach';
import {
  createGoRpcHost,
  ReviewReportError,
  ReviewReportService,
  type ReviewReportResult,
} from '../src/index';

function makeCandidate(move: MovePoint, gtp: string, order: number, winrate: number, scoreLead: number): Candidate {
  return { move, gtp, order, visits: 200, winrate, scoreLead, prior: 0.25, pv: [move] };
}

function makeEval(toPlay: Color, candidates: Candidate[], komi = 7.5): Evaluation {
  const top = candidates[0];
  return {
    turn: 0,
    toPlay,
    visits: 200,
    winrate: top?.winrate ?? 0.5,
    scoreLead: top?.scoreLead ?? 0,
    candidates,
    isFinal: true,
    size: { w: 19, h: 19 },
    metadata: {
      perspective: 'BLACK',
      scoreUnit: 'points',
      winrateUnit: 'fraction',
      rules: 'chinese',
      komi,
      isFinal: true,
      visits: 200,
      analyzedAt: 1700000000000,
    },
  };
}

function build32MoveGameWithCache(includeCache = true): Game {
  const game = Game.create({ komi: 7.5, rules: 'chinese' });
  for (let i = 0; i < 32; i++) {
    const color: Color = i % 2 === 0 ? 'B' : 'W';
    const pt = { x: (i * 3) % 19, y: Math.floor((i * 3) / 19) % 19 };
    if (includeCache) {
      game.evalCache.set(game.current.id, makeEval(color, [
        makeCandidate(pt, 'D16', 0, 0.52, 0.8),
      ]));
    }
    game.play(pt);
  }
  return game;
}

describe('@gosoul/suite ReviewReportService & reviewReport RPC', () => {
  it('generates report and ReviewUiReportPayload with matching analysisRevision for 30+ moves', async () => {
    const game = build32MoveGameWithCache(true);
    const engine = new KataGoEngine();
    const coach = createGoCoachTools({ game, engine });
    const host = createGoRpcHost({ game, engine, coach });

    const events: string[] = [];
    host.subscribe((ev) => events.push(ev.type));

    const res = await host.handle({
      requestId: 'req-report-1',
      type: 'reviewReport',
      payload: {},
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      const data = res.payload as ReviewReportResult;
      assert.equal(data.requestId, 'req-report-1');
      assert.equal(data.analysisRevision, game.analysisRevision);
      assert.equal(data.report.timeline.length, 32);
      assert.equal(data.payload.strengthDisplay.black.badge, '实验/未校准');
      assert.equal(data.payload.strengthDisplay.white.badge, '实验/未校准');
    }
    assert.ok(events.includes('reviewProgress'));
    // Must NOT emit snapshot on report build
    assert.equal(events.includes('snapshot'), false);
    host.close();
  });

  it('returns STALE_REVISION when analysisRevision changes mid-flight', async () => {
    const game = Game.create({ komi: 7.5, rules: 'chinese' });
    const rootId = game.current.id;
    game.evalCache.set(rootId, makeEval('B', [makeCandidate({ x: 3, y: 3 }, 'D16', 0, 0.55, 1.2)]));
    game.play({ x: 0, y: 18 }); // A1 -> triggers allowMoves supplement

    const svc = new ReviewReportService({
      game,
      configHash: 'cfg-1',
      engine: {
        async analyze() {
          // Mutate komi while supplement is running -> bumps analysisRevision
          game.setInfo({ komi: 6.5 });
          return makeEval('B', [makeCandidate({ x: 0, y: 18 }, 'A1', 0, 0.45, -2.0)]);
        },
      },
    });

    await assert.rejects(
      () => svc.build(),
      (err: unknown) => err instanceof ReviewReportError && err.code === 'STALE_REVISION',
    );
  });

  it('returns CANCELLED when cancelReviewReport is called mid-flight', async () => {
    const game = Game.create({ komi: 7.5, rules: 'chinese' });
    const rootId = game.current.id;
    game.evalCache.set(rootId, makeEval('B', [makeCandidate({ x: 3, y: 3 }, 'D16', 0, 0.55, 1.2)]));
    game.play({ x: 0, y: 18 });

    const engine = new KataGoEngine();
    engine.analyze = async (_spec, opts) => new Promise((_resolve, reject) => {
      opts?.signal?.addEventListener('abort', () => reject(new Error('ABORTED')), { once: true });
    });
    const coach = createGoCoachTools({ game, engine });
    const host = createGoRpcHost({ game, engine, coach });

    const pending = host.handle({ requestId: 'req-cancel-target', type: 'reviewReport', payload: {} });
    await new Promise((r) => setTimeout(r, 10));
    const cancelRes = await host.handle({
      requestId: 'req-do-cancel',
      type: 'cancelReviewReport',
      payload: { targetRequestId: 'req-cancel-target' },
    });
    assert.equal(cancelRes.ok, true);

    const finalRes = await pending;
    assert.equal(finalRes.ok, false);
    if (!finalRes.ok) assert.equal(finalRes.error?.code, 'CANCELLED');
    host.close();
  });

  it('rejects concurrent second reviewReport with REVIEW_BUSY without starting second engine task', async () => {
    const game = Game.create({ komi: 7.5, rules: 'chinese' });
    const rootId = game.current.id;
    game.evalCache.set(rootId, makeEval('B', [makeCandidate({ x: 3, y: 3 }, 'D16', 0, 0.55, 1.2)]));
    game.play({ x: 0, y: 18 });

    let engineCalls = 0;
    let releaseFirst!: () => void;
    const engine = new KataGoEngine();
    engine.analyze = async () => {
      engineCalls++;
      await new Promise<void>((r) => { releaseFirst = r; });
      return makeEval('B', [makeCandidate({ x: 0, y: 18 }, 'A1', 0, 0.45, -2.0)]);
    };
    const coach = createGoCoachTools({ game, engine });
    const host = createGoRpcHost({ game, engine, coach });

    const first = host.handle({ requestId: 'req-busy-1', type: 'reviewReport', payload: {} });
    await new Promise((r) => setTimeout(r, 10));

    const second = await host.handle({ requestId: 'req-busy-2', type: 'reviewReport', payload: {} });
    assert.equal(second.ok, false);
    if (!second.ok) assert.equal(second.error?.code, 'REVIEW_BUSY');
    assert.equal(engineCalls, 1);

    releaseFirst();
    const firstRes = await first;
    assert.equal(firstRes.ok, true);
    host.close();
  });

  it('returns report with 实验/未校准 and insufficient strength when evalCache is empty', async () => {
    const game = build32MoveGameWithCache(false);
    const engine = new KataGoEngine();
    const coach = createGoCoachTools({ game, engine });
    const host = createGoRpcHost({ game, engine, coach });

    const res = await host.handle({ requestId: 'req-empty-cache', type: 'reviewReport', payload: {} });
    assert.equal(res.ok, true);
    if (res.ok) {
      const data = res.payload as ReviewReportResult;
      assert.equal(data.report.strength.black.rankRange, '样本量不足');
      assert.equal(data.report.strength.black.experimentalLabel, '实验/未校准');
      assert.equal(data.payload.strengthDisplay.black.badge, '实验/未校准');
      assert.ok(data.report.provenance.movesNeedingAllowMoves.length > 0);
    }
    host.close();
  });
});
