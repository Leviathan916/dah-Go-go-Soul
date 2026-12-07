/**
 * 真实 KataGo + 新 Web RPC 的端到端冒烟（在容器里直接跑，不经过 DSH）：
 *   启动引擎 → /api/go-katago/rpc 上的 HTTP 请求 → 分析 → 应用贴目 → 重新分析 → 停止
 *
 *   node --import tsx scripts/smoke-rpc-live.ts
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { Game } from '@dsh-go/go-core';
import { createHttpTransport } from '@dsh-go/dsh-adapter';
import { createGoCoachTools } from '@dsh-go/go-coach-bridge';
import { KataGoEngine } from '@dsh-go/katago-service';
import {
  GoRpcClient, LiveAnalysisController, createGoRpcHost, mountGoRpcBridge,
} from '../packages/go-suite/src/index';

const BIN = process.env.KATAGO_BIN ?? '/root/katago/katago';
const MODEL = process.env.KATAGO_MODEL ?? '/sdcard/katago/g170-b6c96.bin.gz';
const CFG = process.env.KATAGO_CFG ?? '/root/katago/analysis.cfg';
const VISITS = Number(process.env.KATAGO_VISITS ?? 80);
const sgf = '(;GM[1]SZ[19]KM[7.5]RU[Chinese]PB[黑]PW[白];B[pd];W[dd];B[pq];W[dp];B[fq];W[cn];B[jp])';

const ok = (cond: boolean, msg: string): void => { console.log(cond ? '  ✓' : '  ✗', msg); if (!cond) process.exitCode = 1; };

const engine = new KataGoEngine({ executable: BIN, modelPath: MODEL, configPath: CFG });
engine.on('log', (level, message) => console.log(`[engine:${level}]`, message));
const game = Game.fromSgf(sgf);
const coach = createGoCoachTools({ game, engine });
const live = new LiveAnalysisController(game, engine, { maxVisits: VISITS, debounceMs: 0 });
const host = createGoRpcHost({ game, engine, coach, live, liveOptions: { maxVisits: VISITS, debounceMs: 0 }, modelLabel: MODEL.split('/').pop() });

let routeHandler: ((req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void | Promise<void>) | undefined;
const webServer = {
  register(route: { handler: typeof routeHandler }) { routeHandler = route.handler; return () => { routeHandler = undefined; }; },
};
const ctx = { get: (name: string) => (name === 'webServer' ? webServer : undefined) };
const unmount = mountGoRpcBridge(ctx, host);
const server = createServer((req, res) => { void routeHandler!(req, res); });
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = (server.address() as AddressInfo).port;
const client = new GoRpcClient(createHttpTransport({ endpoint: `http://127.0.0.1:${port}/api/go-katago/rpc`, pollMs: 20 }));

try {
  console.log('starting engine…');
  await engine.start();
  console.log('health:', await engine.health());

  const st = await client.call<{ state: string; model?: string; queue: { pending: number } }>('engineStatus');
  ok(st.state === 'ready', `engineStatus.state = ${st.state}`);
  ok(st.model === MODEL.split('/').pop(), `engineStatus.model = ${st.model}`);
  ok(st.queue.pending === 0, 'queue empty');

  const nodeId = game.getSnapshot().line[4]!.id;
  const ev = await client.call<{ evaluation: { winrate: number; candidates: unknown[]; isFinal: boolean; metadata: { komi: number } } }>(
    'analyze', { nodeId, maxVisits: VISITS, includeOwnership: true },
  );
  ok(ev.evaluation.candidates.length > 0, `analyze returned ${ev.evaluation.candidates.length} candidates`);
  ok(ev.evaluation.isFinal === true, 'final evaluation');
  ok(ev.evaluation.metadata.komi === 7.5, 'evaluation metadata komi = 7.5');

  const before = game.analysisRevision;
  const applied = await client.call<{ analysisRevision: number; info: { komi: number }; sourceInfo: { komi: number } }>('setInfo', { komi: 8.5 });
  ok(applied.analysisRevision === before + 1, 'setInfo bumps analysisRevision');
  ok(applied.info.komi === 8.5 && applied.sourceInfo.komi === 7.5, 'effective komi 8.5, SGF source komi 7.5');
  ok(game.evalCache.size === 0, 'old evaluations cleared on rules change');

  const queued = await client.call<{ queued: boolean }>('requestAnalysis', { nodeId, reason: 'settings', mode: 'review' });
  ok(queued.queued === true, 'requestAnalysis(settings) queued');
  const start = Date.now();
  while (Date.now() - start < 20_000) {
    const cache = game.evalCache.get(nodeId);
    if (cache?.isFinal && cache.metadata.komi === 8.5) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const fresh = game.evalCache.get(nodeId);
  ok(!!fresh, 'new evaluation written to cache');
  ok(fresh?.metadata.komi === 8.5, `new evaluation used komi ${fresh?.metadata.komi}`);
  ok(fresh?.visits === VISITS || (fresh?.visits ?? 0) > 0, `visits = ${fresh?.visits}`);

  const off = await client.call<{ enabled: boolean }>('setAutoAnalyze', { enabled: false });
  ok(off.enabled === false, 'autoAnalyze turned off');
  const skipped = await client.call<{ queued: boolean; skipped?: string }>('requestAnalysis', { nodeId, reason: 'navigate', mode: 'review' });
  ok(skipped.skipped === 'auto-off', 'navigate request blocked while auto off');

  const stopped = await client.call<{ state: string }>('engineStop');
  ok(stopped.state === 'stopped', `engineStop -> ${stopped.state}`);
} finally {
  client.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  unmount?.();
  host.close();
  await engine.stop();
  live.dispose();
}
