import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, pointToSgf, type Evaluation, type PositionSpec } from '@dsh-go/go-core';
import type { AnalysisEngine, AnalyzeOptions } from '@dsh-go/katago-service';
import { LiveAnalysisController } from '../src/index';

const sgf = (n: number): string => '(;GM[1]SZ[19]KM[7.5]' + Array.from({ length: n }, (_, i) =>
  `;${i % 2 ? 'W' : 'B'}[${pointToSgf({ x: i % 10, y: 2 * Math.floor(i / 10) + 1 })}]`).join('') + ')';

const evaluationAt = (turn: number): Evaluation => ({
  turn, toPlay: turn % 2 === 0 ? 'B' : 'W', visits: 10, winrate: 0.5, scoreLead: 0,
  candidates: [], isFinal: true, size: { w: 19, h: 19 },
  metadata: {
    perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction',
    rules: 'chinese', komi: 7.5, isFinal: true, visits: 10, analyzedAt: 0,
  },
});

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** 可手动控制何时返回结果的假引擎；AbortSignal 只记录，不主动 reject（用于模拟迟到响应）。 */
class ManualEngine implements AnalysisEngine {
  readonly state = 'ready' as const;
  readonly calls: Array<{ spec: PositionSpec; opts: AnalyzeOptions }> = [];
  readonly pending: Array<{ resolve: (ev: Evaluation) => void; aborted: boolean }> = [];

  analyze(spec: PositionSpec, opts: AnalyzeOptions = {}): Promise<Evaluation> {
    this.calls.push({ spec, opts });
    return new Promise<Evaluation>((resolve) => {
      const record = { resolve, aborted: false };
      opts.signal?.addEventListener('abort', () => { record.aborted = true; });
      this.pending.push(record);
    });
  }

  analyzeTurns(): Promise<Evaluation[]> {
    return Promise.reject(new Error('not used in these tests'));
  }

  flush(ev: Evaluation): void {
    this.pending.shift()?.resolve(ev);
  }
}

test('scenario 2: navigation does not bump the revision, so the analysed node may still receive its result', async () => {
  const game = Game.fromSgf(sgf(6));
  const engine = new ManualEngine();
  const live = new LiveAnalysisController(game, engine, { debounceMs: 0 });
  const ids = game.lineThrough().map((node) => node.id);

  live.requestAnalysis({ nodeId: ids[2]!, reason: 'navigate', mode: 'review' });
  const revision = game.analysisRevision;
  game.selectNode(ids[4]!);
  assert.equal(game.analysisRevision, revision, 'navigation is not an analysis edit');
  assert.equal(engine.pending[0]!.aborted, false, 'the in-flight request must not be cancelled');

  engine.flush(evaluationAt(2));
  await tick();
  assert.equal(game.evalCache.get(ids[2]!)?.turn, 2, 'late result for the still-valid node is accepted');
  live.dispose();
});

test('scenario 1: changing komi cancels the in-flight request and drops its late result', async () => {
  const game = Game.fromSgf(sgf(6));
  const engine = new ManualEngine();
  const live = new LiveAnalysisController(game, engine, { debounceMs: 0 });
  const ids = game.lineThrough().map((node) => node.id);

  live.requestAnalysis({ nodeId: ids[3]!, reason: 'navigate', mode: 'review' });
  assert.equal(engine.pending.length, 1);

  game.setInfo({ komi: 8.5 });
  assert.equal(engine.pending[0]!.aborted, true, 'a komi change must cancel the live analysis');

  engine.flush(evaluationAt(3)); // 迟到的旧结果
  await tick();
  assert.equal(game.evalCache.has(ids[3]!), false, 'stale result must not be written back');
  live.dispose();
});

test('deleting the analysed node invalidates its pending result', async () => {
  const game = Game.fromSgf(sgf(6));
  const engine = new ManualEngine();
  const live = new LiveAnalysisController(game, engine, { debounceMs: 0 });
  const ids = game.lineThrough().map((node) => node.id);

  live.requestAnalysis({ nodeId: ids[5]!, reason: 'research-move', mode: 'research' });
  game.deleteNode(ids[5]!);
  engine.flush(evaluationAt(5));
  await tick();
  assert.equal(game.evalCache.has(ids[5]!), false);
  live.dispose();
});

test('rules change behaves like komi: bump, clear cache, cancel live analysis', async () => {
  const game = Game.fromSgf(sgf(4));
  const engine = new ManualEngine();
  const live = new LiveAnalysisController(game, engine, { debounceMs: 0 });
  const ids = game.lineThrough().map((node) => node.id);
  game.evalCache.set(ids[1]!, evaluationAt(1));

  live.requestAnalysis({ nodeId: ids[2]!, reason: 'navigate', mode: 'review' });
  game.setInfo({ rules: 'japanese' });
  assert.equal(engine.pending[0]!.aborted, true);
  assert.equal(game.evalCache.size, 0, 'rules change drops all cached evaluations');
  live.dispose();
});

test('dispose cancels the in-flight request and unsubscribes from the game', () => {
  const game = Game.fromSgf(sgf(4));
  const engine = new ManualEngine();
  const live = new LiveAnalysisController(game, engine, { debounceMs: 0 });
  const ids = game.lineThrough().map((node) => node.id);
  live.requestAnalysis({ nodeId: ids[1]!, reason: 'navigate', mode: 'review' });
  live.dispose();
  assert.equal(engine.pending[0]!.aborted, true, 'dispose cancels the current request');

  live.requestAnalysis({ nodeId: ids[2]!, reason: 'navigate', mode: 'review' });
  game.setInfo({ komi: 9.5 });
  assert.equal(engine.pending[1]!.aborted, false, 'after dispose, edits no longer cancel new requests');
});
