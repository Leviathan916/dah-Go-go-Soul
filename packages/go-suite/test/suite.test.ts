import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, pointToSgf } from '@dsh-go/go-core';
import { KataGoEngine } from '@dsh-go/katago-service';
import type { CordisLikeContext } from '@dsh-go/dsh-adapter';
import { LiveAnalysisController, apply, createGoSuite } from '../src/index';
import { MOCK, alive, mkEngine, until } from '../../katago-service/test/helpers';

const sgf = (n: number) => '(;GM[1]SZ[19]KM[7.5]' + Array.from({ length: n }, (_, i) =>
  `;${i % 2 ? 'W' : 'B'}[${pointToSgf({ x: i % 10, y: 2 * Math.floor(i / 10) + 1 })}]`).join('') + ')';

test('live analysis: rapid scrubbing only analyses the last position; partial → final land in the cache', async () => {
  const game = Game.fromSgf(sgf(20));
  const engine = mkEngine();
  await engine.start();
  const live = new LiveAnalysisController(game, engine, { maxVisits: 400, debounceMs: 40, partialEverySec: 0.1 });
  const ids = game.lineThrough().map((n) => n.id);
  const before = engine.stats.sent;
  for (const i of [3, 4, 5, 6, 7, 8, 9, 10]) live.requestAnalysis({ nodeId: ids[i]!, reason: 'navigate', mode: 'review' });
  await until(() => game.evalCache.get(ids[10]!)?.isFinal === true);
  assert.equal(engine.stats.sent - before, 1, 'seven superseded requests never reached KataGo');
  for (const i of [3, 4, 5, 6, 7, 8, 9]) assert.equal(game.evalCache.has(ids[i]!), false);
  assert.equal(game.evalCache.get(ids[10]!)!.turn, 10);
  assert.equal(game.getSnapshot().line[10]!.evaluation?.visits, 400);

  // 研究模式落子：不防抖，立即分析
  live.requestAnalysis({ nodeId: ids[11]!, reason: 'research-move', mode: 'research' });
  await until(() => game.evalCache.get(ids[11]!)?.isFinal === true);

  // cancelAnalysis 会中止在途请求且不报错
  const errors: unknown[] = [];
  const live2 = new LiveAnalysisController(game, engine, { maxVisits: 40000, debounceMs: 0 }, { onError: (e) => errors.push(e) });
  live2.requestAnalysis({ nodeId: ids[15]!, reason: 'research-move', mode: 'research' });
  await new Promise((r) => setTimeout(r, 30));
  live2.cancelAnalysis();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(engine.queue.inFlight, 0);
  assert.deepEqual(errors, [], 'cancellation is not reported as an error');
  assert.equal(game.evalCache.has(ids[15]!), false);
  await engine.stop();
});

test('createGoSuite: coach tools and live controller share one Game and one engine', async () => {
  const engine = mkEngine();
  await engine.start();
  let reviewed = false;
  const suite = createGoSuite({ engine, game: Game.fromSgf(sgf(30)), onReviewDone: (r) => { reviewed = r.ok; } });
  suite.game.goToMove(10);
  const r = await suite.runReview({ quickVisits: 10, deepVisits: 40, keyMoves: 2 });
  assert.ok(r.ok && reviewed);
  assert.equal(suite.game.getSnapshot().line.filter((e) => e.evaluation).length, 31, 'review fills the whole curve');

  const branch = await suite.coach.call('apply_variation_branch', { moves: ['K10'], fromMoveNumber: 10 });
  assert.ok(branch.ok);
  assert.equal(suite.game.current.parent!.id, suite.game.lineThrough()[10]!.id);

  const old = suite.game;
  const oldIds = old.lineThrough().map((n) => n.id);
  suite.loadSgf(sgf(4));
  assert.equal(suite.game, old, 'Game identity is preserved, mounted UI and tools stay valid');
  assert.equal(suite.game.lineThrough().length, 5);
  assert.ok(suite.game.lineThrough().every((n) => !oldIds.includes(n.id)), 'node ids are never reused');
  assert.equal(suite.game.evalCache.size, 0);
  const st = await suite.coach.call('get_current_board_state', {});
  assert.ok(st.ok);
  assert.equal(st.data.totalMovesInLine, 4);
  assert.throws(() => suite.loadSgf('not an sgf'));
  assert.equal(suite.game.lineThrough().length, 5, 'a failed load leaves the game untouched');
  await engine.stop();
});

/** 模拟 Cordis Context 的最小子集：set 暴露为属性并返回注销函数；on('dispose') 收集回调 */
function fakeCtx() {
  const disposers: (() => unknown)[] = [];
  const logs: string[] = [];
  const ctx = {
    provide() {},
    set(name: string, value: unknown) { (ctx as Record<string, unknown>)[name] = value; return () => { delete (ctx as Record<string, unknown>)[name]; }; },
    on(event: string, cb: () => unknown) { if (event === 'dispose') disposers.push(cb); },
    logger: () => ({ debug() {}, info() {}, warn: (...a: unknown[]) => logs.push(a.join(' ')), error: (...a: unknown[]) => logs.push(a.join(' ')) }),
  } as unknown as CordisLikeContext;
  return { ctx, disposers, logs };
}

test('Cordis entry: registers services, tools work end-to-end, dispose stops the engine (no orphan)', async () => {
  const { ctx, disposers } = fakeCtx();
  await apply(ctx, {
    katago: { executable: process.execPath, prefixArgs: [MOCK], modelPath: import.meta.filename, configPath: import.meta.filename, healthCheckIntervalMs: 0 },
    initialSgf: sgf(12),
  });
  for (const s of ['katago', 'goGame', 'goCoach', 'goWorkbench']) assert.ok(ctx[s], `service ${s} registered`);
  const engine = ctx.katago as KataGoEngine;
  await until(() => engine.state === 'ready', 8000);
  const pid = engine.pid!;

  const coach = ctx.goCoach as { call(n: string, a: unknown): Promise<{ ok: boolean; data?: any }> };
  const r0 = await coach.call('analyze_position', { maxVisits: 10 });
  assert.equal(r0.data!.scoreLeadBlack, 1.5, 'cursor starts at the root');
  (ctx.goGame as Game).goToEnd();
  const r = await coach.call('analyze_position', { maxVisits: 10 });
  assert.ok(r.ok);
  assert.equal(r.data!.scoreLeadBlack, -6, 'mock evaluates the position after 12 moves');
  assert.equal(typeof (ctx.goWorkbench as { mount: unknown }).mount, 'function');

  for (const d of disposers) await d();
  assert.equal(engine.state, 'stopped');
  assert.equal(alive(pid), false);
  assert.equal(ctx.katago, undefined, 'service unregistered on dispose');
});

test('Cordis entry degrades gracefully: missing model path → logged, tools report ENGINE_NOT_READY', async () => {
  const { ctx, logs } = fakeCtx();
  await apply(ctx, { katago: { executable: process.execPath, prefixArgs: [MOCK] }, initialSgf: '(;SZ[19];B[pd])' });
  assert.ok(logs.some((l) => /配置不完整/.test(l)));
  const coach = ctx.goCoach as { call(n: string, a: unknown): Promise<{ ok: boolean; error?: { code: string } }> };
  const r = await coach.call('analyze_position', {});
  assert.equal(r.ok, false);
  assert.equal(r.error!.code, 'ENGINE_NOT_READY');
  assert.equal((await coach.call('get_current_board_state', {})).ok, true, 'board tools still work without an engine');

  const bad = fakeCtx();
  await apply(bad.ctx, { initialSgf: 'garbage' });
  assert.ok(bad.logs.some((l) => /initialSgf 解析失败/.test(l)));
  assert.ok(bad.ctx.goGame);
});
