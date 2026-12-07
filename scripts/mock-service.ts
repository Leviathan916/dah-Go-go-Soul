/**
 * 无 KataGo 的本地 mock 服务：假引擎 + 真 Game/RPC/事件。
 * 供 UI 开发使用：npm run mock:service
 */
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';

import { Game, opposite, pointToGtp, type Evaluation, type PositionSpec } from '@dsh-go/go-core';
import { createNodeHttpHandler } from '@dsh-go/dsh-adapter';
import { GoGameService } from '@gosoul/game-service';

const PORT = Number(process.env.GOSOUL_MOCK_PORT ?? 34100);
const HOST = process.env.GOSOUL_MOCK_HOST ?? '127.0.0.1';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const STARS = ['D4', 'Q4', 'D16', 'Q16', 'K10', 'R6', 'C14', 'Q10', 'D10', 'K4'];

class MockEngine extends EventEmitter {
  state: 'stopped' | 'starting' | 'ready' | 'restarting' | 'stopping' | 'failed' = 'ready';
  pid = 4242;
  queue = { pending: 0, inFlight: 0, delayed: 0 };
  config = { modelPath: 'mock-model.bin.gz' };

  async start(): Promise<void> { this.state = 'ready'; this.emit('state', 'ready', 'stopped'); }
  async stop(): Promise<void> { this.state = 'stopped'; this.emit('state', 'stopped', 'ready'); }
  async restart(): Promise<void> { await this.stop(); await this.start(); }
  async health() { return { version: 'mock-1.0', gitHash: 'mock', latencyMs: 1, inFlight: 0, pending: 0, restarts: 0 }; }

  async analyze(spec: PositionSpec, options: { maxVisits?: number; topN?: number; includeOwnership?: boolean; onPartial?: (ev: Evaluation) => void; signal?: AbortSignal } = {}): Promise<Evaluation> {
    this.queue.inFlight = 1;
    await sleep(80);
    const maxVisits = options.maxVisits ?? 200;
    const evalResult = this.evaluate(spec, maxVisits, options.includeOwnership === true);
    if (options.onPartial) options.onPartial({ ...evalResult, isFinal: false, visits: Math.floor(maxVisits / 2) });
    this.queue.inFlight = 0;
    return evalResult;
  }

  async analyzeTurns(spec: PositionSpec, turns: number[], options: { maxVisits?: number; includeOwnership?: boolean; onTurn?: (turn: number, ev: Evaluation, done: number, total: number) => void } = {}): Promise<Evaluation[]> {
    const out: Evaluation[] = [];
    for (let i = 0; i < turns.length; i++) {
      const turn = turns[i]!;
      const sub: PositionSpec = { ...spec, moves: spec.moves.slice(0, turn), nodeIds: spec.nodeIds.slice(0, turn + 1) };
      const ev = this.evaluate(sub, options.maxVisits ?? 50, options.includeOwnership === true);
      out.push(ev);
      options.onTurn?.(turn, ev, i + 1, turns.length);
    }
    return out;
  }

  private evaluate(spec: PositionSpec, visits: number, ownership: boolean): Evaluation {
    const turn = spec.moves.length;
    const toPlay = turn === 0 ? spec.initialPlayer : opposite(spec.moves[turn - 1]!.color);
    const scoreLead = Math.sin(turn / 7) * 4 + 1.5;
    const winrate = 1 / (1 + Math.exp(-scoreLead / 6));
    const size = spec.size;
    const candidates = STARS.slice(0, Math.max(1, 4)).map((gtp, i) => {
      const x = 'ABCDEFGHJKLMNOPQRST'.indexOf(gtp[0]!);
      const y = size.h - Number(gtp.slice(1));
      return {
        move: { x, y }, gtp, order: i, visits: Math.max(1, Math.round(visits / (i + 2))),
        winrate: Math.max(0.02, Math.min(0.98, winrate - i * 0.015)),
        scoreLead: scoreLead - i * 0.8,
        prior: 0.3 / (i + 1),
        pv: [{ x, y }, { x: 3, y: 3 }, { x: 15, y: 15 }],
      };
    });
    return {
      turn, toPlay, visits, winrate, scoreLead, candidates,
      ...(ownership ? { ownership: Array.from({ length: size.w * size.h }, (_, i) => (i % size.w < size.w / 2 ? 0.4 : -0.4)) } : {}),
      isFinal: true, size,
      metadata: {
        perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction',
        rules: spec.rules, komi: spec.komi, isFinal: true, visits: Math.round(visits), analyzedAt: Date.now(), modelId: 'mock-model.bin.gz',
      },
    };
  }
}

const engine = new MockEngine();
const service = new GoGameService({
  engine: engine as never,
  sgf: process.env.GOSOUL_MOCK_SGF ?? '(;GM[1]SZ[19]KM[7.5]RU[Chinese]PB[Mock]PW[UI];B[pd];W[dd];B[pq];W[dp];B[fq];W[cn])',
  live: { maxVisits: 200, debounceMs: 0 },
  modelLabel: 'mock-model.bin.gz',
});
const handler = createNodeHttpHandler(service.rpc, { path: '/api/gosoul/rpc', pollTimeoutMs: 20_000 });
const legacy = createNodeHttpHandler(service.rpc, { path: '/api/go-katago/rpc', pollTimeoutMs: 20_000 });

const server = createServer((req, res) => {
  void (async () => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/health') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ ok: true, state: 'ready', mock: true }));
      return;
    }
    const handled = await (url.pathname === '/api/gosoul/rpc' ? handler : url.pathname === '/api/go-katago/rpc' ? legacy : null)?.(req, res);
    if (!handled) { res.statusCode = 404; res.end('not found'); }
  })();
});
await new Promise<void>((resolve) => server.listen(PORT, HOST, resolve));
console.log(`GoSoul mock 服务：http://${HOST}:${PORT}`);
console.log(`  RPC  http://${HOST}:${PORT}/api/gosoul/rpc`);
console.log(`  健康 http://${HOST}:${PORT}/health`);
console.log('  （假引擎，无 token；仅供 UI 开发）');

const shutdown = async (): Promise<void> => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  service.dispose();
  process.exit(0);
};
process.on('SIGTERM', () => { void shutdown(); });
process.on('SIGINT', () => { void shutdown(); });
