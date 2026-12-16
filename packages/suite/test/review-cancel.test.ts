import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, type Candidate, type Color, type Evaluation, type MovePoint } from '@gosoul/core';
import { KataGoEngine } from '@gosoul/engine';
import { createGoCoachTools } from '@gosoul/coach';
import { createGoRpcHost, ReviewReportError, ReviewReportService } from '../src/index';

function makeCandidate(move: MovePoint, gtp: string, order: number, winrate: number, scoreLead: number): Candidate {
  return { move, gtp, order, visits: 200, winrate, scoreLead, prior: 0.25, pv: [move] };
}
function makeEval(toPlay: Color, candidates: Candidate[]): Evaluation {
  const top = candidates[0]!;
  return { turn: 0, toPlay, visits: 200, winrate: top.winrate, scoreLead: top.scoreLead, candidates, isFinal: true, size: { w: 19, h: 19 }, metadata: { perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction', rules: 'chinese', komi: 7.5, isFinal: true, visits: 200, analyzedAt: 0 } };
}
function setup() {
  const game = Game.create({ komi: 7.5, rules: 'chinese' });
  game.evalCache.set(game.current.id, makeEval('B', [makeCandidate({ x: 3, y: 3 }, 'D16', 0, 0.55, 1.2)]));
  game.play({ x: 0, y: 18 });
  const engine = new KataGoEngine();
  engine.analyze = async (_spec, opts) => new Promise((_resolve, reject) => {
    opts?.signal?.addEventListener('abort', () => reject(new Error('ABORTED')), { once: true });
  });
  return { game, engine };
}

test('review cancel: already-aborted controller does not report a second cancellation', async () => {
  const { game, engine } = setup();
  const svc = new ReviewReportService({ game, engine, configHash: 'cfg' });
  const pending = svc.build();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(svc.isBusy, true);
  assert.equal(svc.cancel(), true, 'first cancel aborts the active task');
  assert.equal(svc.cancel(), false, 'second cancel on already-aborted task is not a new success');
  assert.equal(svc.isBusy, true, 'busy remains until the task actually settles');
  await assert.rejects(pending, (e: unknown) => e instanceof ReviewReportError && e.code === 'CANCELLED');
  assert.equal(svc.isBusy, false);
  assert.equal(svc.cancel(), false, 'completed task cannot be cancelled');
});

test('review cancel: cancelAll reports one review cancellation only', async () => {
  const { game, engine } = setup();
  const host = createGoRpcHost({ game, engine, coach: createGoCoachTools({ game, engine }) });
  const pending = host.handle({ requestId: 'rr-1', type: 'reviewReport', payload: {} });
  await new Promise((r) => setTimeout(r, 10));
  const first = await host.handle({ requestId: 'ca-1', type: 'cancelAll', payload: {} });
  assert.equal(first.ok, true);
  if (first.ok) assert.deepEqual(first.payload, { cancelled: true, count: 0 });
  const second = await host.handle({ requestId: 'ca-2', type: 'cancelAll', payload: {} });
  assert.equal(second.ok, true);
  if (second.ok) assert.deepEqual(second.payload, { cancelled: false, count: 0 });
  const final = await pending;
  assert.equal(final.ok, false);
  if (!final.ok) assert.equal(final.error?.code, 'CANCELLED');
  const third = await host.handle({ requestId: 'ca-3', type: 'cancelAll', payload: {} });
  assert.equal(third.ok, true);
  if (third.ok) assert.deepEqual(third.payload, { cancelled: false, count: 0 });
  host.close();
});
