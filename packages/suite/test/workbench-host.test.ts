import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { Game, pointToSgf } from '@gosoul/core';
import { createMemoryTransport } from '@gosoul/dsh-adapter';
import { createGoCoachTools } from '@gosoul/coach';
import { createGoRpcHost, GoRpcClient, GoRpcClientError, GO_RPC_PATH, mountGoRpcBridge } from '../src/index';
import type { RpcLiveController } from '../src/index';
import { mkEngine, until } from '../../engine/test/helpers';

const sgf = (n: number): string => '(;GM[1]SZ[19]KM[7.5]RU[Chinese]' +
  Array.from({ length: n }, (_, i) => `;${i % 2 ? 'W' : 'B'}[${pointToSgf({ x: i % 10, y: 2 * Math.floor(i / 10) + 1 })}]`).join('') + ')';

function fakeLive() {
  const calls: Array<{ nodeId: string; reason: string; mode: string }> = [];
  let cancels = 0;
  let options: Record<string, unknown> | undefined;
  const live: RpcLiveController = {
    requestAnalysis(req) { calls.push(req); },
    cancelAnalysis() { cancels += 1; },
    setOptions(next) { options = next as Record<string, unknown>; },
  };
  return { live, calls, cancels: () => cancels, options: () => options };
}

async function setup(moves = 6) {
  const game = Game.fromSgf(sgf(moves));
  const engine = mkEngine();
  await engine.start();
  const coach = createGoCoachTools({ game, engine });
  const fake = fakeLive();
  const host = createGoRpcHost({
    game, engine, coach, live: fake.live,
    liveOptions: { maxVisits: 123, topN: 5, includeOwnership: false, partialEverySec: 0, debounceMs: 0 },
    modelLabel: 'g170.bin.gz',
  });
  const client = new GoRpcClient(createMemoryTransport(host));
  return { game, engine, coach, host, client, ...fake };
}

test('workbench host: 引擎状态来自真实订阅（状态/队列/模型/分析参数）', async () => {
  const { engine, host, client } = await setup();
  try {
    const st = await client.call<{ state: string; pid?: number; queue: { inFlight: number }; model?: string; autoAnalyze: boolean; live: { maxVisits: number } }>('engineStatus');
    assert.equal(st.state, 'ready');
    assert.equal(typeof st.pid, 'number');
    assert.ok(st.queue.inFlight >= 0);
    assert.equal(st.model, 'g170.bin.gz');
    assert.equal(st.autoAnalyze, true);
    assert.equal(st.live.maxVisits, 123);
  } finally {
    client.close(); host.close(); await engine.stop();
  }
});

test('workbench host: 应用贴目会清空旧评估、递增 revision，并带上棋谱原始值', async () => {
  const { game, engine, host, client, cancels } = await setup();
  try {
    const nodeId = game.getSnapshot().line[3]!.id;
    await client.call('analyze', { nodeId, maxVisits: 20 });
    assert.equal(game.evalCache.size, 1);
    const before = game.analysisRevision;

    const result = await client.call<{ analysisRevision: number; info: { komi: number }; sourceInfo: { komi: number }; snapshot: { info: { komi: number } } }>('setInfo', { komi: 8.5 });
    assert.equal(result.analysisRevision, before + 1);
    assert.equal(result.info.komi, 8.5);
    assert.equal(result.snapshot.info.komi, 8.5);
    assert.equal(result.sourceInfo.komi, 7.5, 'SGF 原始贴目保留');
    assert.equal(game.evalCache.size, 0, '旧评估被清空');
    assert.ok(cancels() >= 1, '应用设置时取消在途实时分析');
  } finally {
    client.close(); host.close(); await engine.stop();
  }
});

test('workbench host: 非法贴目与不支持的规则被明确拒绝，不会静默回退', async () => {
  const { game, engine, host, client } = await setup();
  try {
    const before = game.info;
    await assert.rejects(client.call('setInfo', { komi: 101 }), (e: unknown) => e instanceof GoRpcClientError && e.code === 'INVALID_KOMI');
    await assert.rejects(client.call('setInfo', { komi: Number.NaN }), (e: unknown) => e instanceof GoRpcClientError && e.code === 'INVALID_KOMI');
    await assert.rejects(client.call('setInfo', { rules: 'korean' }), (e: unknown) => e instanceof GoRpcClientError && e.code === 'RULES_UNSUPPORTED');
    await assert.rejects(client.call('setInfo', { rules: 'aga' }), (e: unknown) => e instanceof GoRpcClientError && e.code === 'RULES_UNSUPPORTED');
    assert.deepEqual(game.info, before, '失败时棋局信息不变');
  } finally {
    client.close(); host.close(); await engine.stop();
  }
});

test('workbench host: 自动分析关闭后翻谱/落子被拦截，手动与设置刷新仍可用', async () => {
  const { game, engine, host, client, calls } = await setup();
  try {
    await client.call('setAutoAnalyze', { enabled: false });
    const skipped = await client.call<{ queued: boolean; skipped?: string }>('requestAnalysis', { nodeId: game.current.id, reason: 'navigate', mode: 'review' });
    assert.equal(skipped.queued, false);
    assert.equal(skipped.skipped, 'auto-off');
    assert.equal(calls.length, 0);

    const manual = await client.call<{ queued: boolean }>('requestAnalysis', { nodeId: game.current.id, reason: 'manual', mode: 'review' });
    assert.equal(manual.queued, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.reason, 'manual');

    const settings = await client.call<{ queued: boolean }>('requestAnalysis', { nodeId: game.current.id, reason: 'settings', mode: 'review' });
    assert.equal(settings.queued, true);
    assert.equal(calls.length, 2);
  } finally {
    client.close(); host.close(); await engine.stop();
  }
});

test('workbench host: 打谱模式与未启动引擎不提交分析', async () => {
  const { game, engine, host, client, calls } = await setup();
  try {
    const kifu = await client.call<{ queued: boolean; skipped?: string }>('requestAnalysis', { nodeId: game.current.id, reason: 'navigate', mode: 'kifu' });
    assert.equal(kifu.skipped, 'kifu-mode');
    assert.equal(calls.length, 0);

    await engine.stop();
    const stopped = await client.call<{ queued: boolean; skipped?: string }>('requestAnalysis', { nodeId: game.current.id, reason: 'navigate', mode: 'review' });
    assert.equal(stopped.skipped, 'engine-not-ready');
    await assert.rejects(
      client.call('requestAnalysis', { nodeId: game.current.id, reason: 'manual', mode: 'review' }),
      (e: unknown) => e instanceof GoRpcClientError && e.code === 'ENGINE_NOT_READY',
    );
  } finally {
    client.close(); host.close(); await engine.stop();
  }
});

test('workbench host: 手动取消分析会通知实时控制器', async () => {
  const { engine, host, client, cancels } = await setup();
  try {
    const before = cancels();
    const result = await client.call<{ cancelled: boolean }>('cancelAnalysis');
    assert.equal(result.cancelled, true);
    assert.equal(cancels(), before + 1);
  } finally {
    client.close(); host.close(); await engine.stop();
  }
});

test('workbench host: 支持规则切换并规范化为 KataGo 名称', async () => {
  const { game, engine, host, client } = await setup();
  try {
    const before = game.analysisRevision;
    const applied = await client.call<{ info: { rules: string }; analysisRevision: number }>('setInfo', { rules: 'Japanese' });
    assert.equal(applied.info.rules, 'japanese');
    assert.equal(applied.analysisRevision, before + 1);
  } finally {
    client.close(); host.close(); await engine.stop();
  }
});

test('workbench host: 分析参数校验并透传给实时控制器', async () => {
  const { engine, host, client, options } = await setup();
  try {
    await assert.rejects(client.call('setLiveOptions', { maxVisits: 0 }), (e: unknown) => e instanceof GoRpcClientError && e.code === 'BAD_REQUEST');
    await assert.rejects(client.call('setLiveOptions', { topN: -1 }), (e: unknown) => e instanceof GoRpcClientError && e.code === 'BAD_REQUEST');
    const saved = await client.call<{ maxVisits: number; includeOwnership: boolean }>('setLiveOptions', { maxVisits: 500, includeOwnership: true });
    assert.equal(saved.maxVisits, 500);
    assert.equal(saved.includeOwnership, true);
    assert.equal((options() as { maxVisits: number }).maxVisits, 500);
  } finally {
    client.close(); host.close(); await engine.stop();
  }
});

test('workbench host: 重复启动被拒绝，引擎状态变化会推送 engineStatus 事件', async () => {
  const { engine, host, client } = await setup();
  const events: string[] = [];
  client.subscribe((event) => { if (event.type === 'engineStatus') events.push((event.payload as { state: string }).state); });
  try {
    await assert.rejects(client.call('engineStart'), (e: unknown) => e instanceof GoRpcClientError && e.code === 'ENGINE_BUSY');
    await client.call('engineStop');
    await until(() => events.includes('stopped'), 5000);
    const st = await client.call<{ state: string }>('engineStatus');
    assert.equal(st.state, 'stopped');
  } finally {
    client.close(); host.close(); await engine.stop();
  }
});

test('workbench host: Web 路由挂载、同源校验与信任栅栏', async () => {
  const { game, engine, coach } = await setup();
  const fake = fakeLive();
  const host = createGoRpcHost({ game, engine, coach, live: fake.live });
  type Route = { path: string; kind: string; handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void | Promise<void> };
  const routes: Route[] = [];
  const webServer = { register(r: Route) { routes.push(r); return () => { routes.splice(routes.indexOf(r), 1); }; } };
  const connection = { requestRejection: ({ headers }: { headers: import('node:http').IncomingMessage['headers'] }) => headers.cookie === 'test-session=accepted' ? undefined : 401 };
  const ctx = { get: (name: string) => (name === 'webServer' ? webServer : name === 'connection' ? connection : undefined) };
  const unmount = mountGoRpcBridge(ctx, host);
  const route = routes.find((r) => r.path === GO_RPC_PATH);
  assert.ok(route, '旧 RPC 路由已注册');
  assert.equal(route!.kind, 'exact');
  assert.ok(routes.some((r) => r.path === '/api/gosoul/rpc'), '新 RPC 路由已注册');

  const server = createServer((req, res) => { void route!.handler(req, res); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const endpoint = `http://127.0.0.1:${port}${GO_RPC_PATH}`;
  const post = (body: unknown, origin: string) => fetch(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json', origin, cookie: 'test-session=accepted' }, body: JSON.stringify(body),
  });
  try {
    const okResponse = await post({ requestId: 'a1', type: 'snapshot' }, `http://127.0.0.1:${port}`);
    assert.equal(okResponse.status, 200);
    const okBody = await okResponse.json() as { ok: boolean; payload: { snapshot: { moveNumber: number } } };
    assert.equal(okBody.ok, true);
    assert.equal(okBody.payload.snapshot.moveNumber, 0);

    const evil = await post({ requestId: 'a2', type: 'snapshot' }, 'http://evil.example');
    assert.equal(evil.status, 403);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    unmount?.();
    host.close();
    await engine.stop();
  }
});

test('workbench host: 信任栅栏拒绝时直接 401，不读取请求体', async () => {
  const { game, engine, coach } = await setup();
  const fake = fakeLive();
  const host = createGoRpcHost({ game, engine, coach, live: fake.live });
  let route: { handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void | Promise<void> } | undefined;
  const webServer = { register(r: typeof route) { route = r; return () => { route = undefined; }; } };
  const connection = { requestRejection: () => 401 };
  const ctx = { get: (name: string) => (name === 'webServer' ? webServer : name === 'connection' ? connection : undefined) };
  const unmount = mountGoRpcBridge(ctx, host);
  const server = createServer((req, res) => { void route!.handler(req, res); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    const response = await fetch(`http://127.0.0.1:${port}${GO_RPC_PATH}`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${port}` },
      body: JSON.stringify({ requestId: 'f1', type: 'snapshot' }),
    });
    assert.equal(response.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    unmount?.();
    host.close();
    await engine.stop();
  }
});
