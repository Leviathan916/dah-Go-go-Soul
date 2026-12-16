import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, type Evaluation, type PositionSpec } from '@gosoul/core';
import type { AnalyzeOptions, AnalysisEngine } from '@gosoul/engine';
import { LiveAnalysisController } from '../src/index';

const SGF = '(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[pd];W[dd];B[pq];W[dp];B[pp])';
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const evaluationAt = (turn: number): Evaluation => ({
  turn, toPlay: turn % 2 === 0 ? 'B' : 'W', visits: 5, winrate: 0.5, scoreLead: 0,
  candidates: [], isFinal: true, size: { w: 19, h: 19 },
  metadata: { perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction', rules: 'chinese', komi: 7.5, isFinal: true, visits: 5, analyzedAt: 0 },
});

class DeferredEngine implements AnalysisEngine {
  readonly state = 'ready' as const;
  readonly pending: Array<{ resolve: (ev: Evaluation) => void; reject: (e: unknown) => void; aborted: boolean }> = [];
  analyzeTurns(): Promise<Evaluation[]> { return Promise.reject(new Error('not used')); }
  analyze(_spec: PositionSpec, opts: AnalyzeOptions = {}): Promise<Evaluation> {
    return new Promise<Evaluation>((resolve, reject) => {
      const rec = { resolve, reject, aborted: false };
      opts.signal?.addEventListener('abort', () => { rec.aborted = true; });
      this.pending.push(rec);
    });
  }
}

test('live lifecycle: normal completion clears only its own controller', async () => {
  const game = Game.fromSgf(SGF);
  const engine = new DeferredEngine();
  const ids = game.lineThrough().map((n) => n.id);
  const live = new LiveAnalysisController(game, engine, { debounceMs: 0 });
  try {
    live.requestAnalysis({ nodeId: ids[1]!, reason: 'manual', mode: 'review' });
    assert.equal(live.hasActiveAnalysis(), true);
    engine.pending[0]!.resolve(evaluationAt(1));
    await tick();
    assert.equal(live.hasActiveAnalysis(), false, 'normal completion must clear controller');
    assert.equal(game.evalCache.has(ids[1]!), true, 'valid result is still stored');
  } finally { live.dispose(); }
});

test('live lifecycle: failure clears controller and reports only non-cancel error', async () => {
  const game = Game.fromSgf(SGF);
  const engine = new DeferredEngine();
  const ids = game.lineThrough().map((n) => n.id);
  let errors = 0;
  const live = new LiveAnalysisController(game, engine, { debounceMs: 0 }, { onError: () => { errors++; } });
  try {
    live.requestAnalysis({ nodeId: ids[1]!, reason: 'manual', mode: 'review' });
    engine.pending[0]!.reject(new Error('engine failed'));
    await tick();
    assert.equal(live.hasActiveAnalysis(), false, 'failure must clear controller');
    assert.equal(errors, 1);
  } finally { live.dispose(); }
});

test('live lifecycle: cancelled task settling late cannot clear a newer controller', async () => {
  const game = Game.fromSgf(SGF);
  const engine = new DeferredEngine();
  const ids = game.lineThrough().map((n) => n.id);
  const live = new LiveAnalysisController(game, engine, { debounceMs: 0 });
  try {
    live.requestAnalysis({ nodeId: ids[1]!, reason: 'manual', mode: 'review' });
    live.requestAnalysis({ nodeId: ids[2]!, reason: 'manual', mode: 'review' });
    assert.equal(engine.pending.length, 2);
    assert.equal(engine.pending[0]!.aborted, true);
    engine.pending[0]!.resolve(evaluationAt(1)); // old task settles after new task started
    await tick();
    assert.equal(live.hasActiveAnalysis(), true, 'old completion must not clear new controller');
    engine.pending[1]!.resolve(evaluationAt(2));
    await tick();
    assert.equal(live.hasActiveAnalysis(), false);
  } finally { live.dispose(); }
});

test('live lifecycle: explicit cancel clears active and late result is not cached', async () => {
  const game = Game.fromSgf(SGF);
  const engine = new DeferredEngine();
  const ids = game.lineThrough().map((n) => n.id);
  const live = new LiveAnalysisController(game, engine, { debounceMs: 0 });
  try {
    live.requestAnalysis({ nodeId: ids[1]!, reason: 'manual', mode: 'review' });
    live.cancelAnalysis();
    assert.equal(live.hasActiveAnalysis(), false);
    engine.pending[0]!.resolve(evaluationAt(1));
    await tick();
    assert.equal(game.evalCache.has(ids[1]!), false);
  } finally { live.dispose(); }
});
