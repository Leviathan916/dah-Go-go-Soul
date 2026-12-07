/**
 * GoSoul 独立服务。
 *
 * - 与 DSH 插件共用 @gosoul/game-service 的装配；
 * - /api/gosoul/rpc 与旧 /api/go-katago/rpc 都指向同一个 RpcHost；
 * - 除 /health 外都要求 Bearer token；
 * - 关闭时先停服务再停引擎，避免孤儿进程。
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { timingSafeEqual } from 'node:crypto';

import { KataGoEngine } from '@dsh-go/katago-service';
import { createNodeHttpHandler } from '@dsh-go/dsh-adapter';
import { GoGameService } from '@gosoul/game-service';
import { DEFAULT_HOST, DEFAULT_PORT, validateConfig, type ServerConfig } from './config';

export const RPC_PATH = '/api/gosoul/rpc';
export const LEGACY_RPC_PATH = '/api/go-katago/rpc';
export const HEALTH_PATH = '/health';

export interface StartedServer {
  host: string;
  port: number;
  url: string;
  service: GoGameService;
  close(): Promise<void>;
}

export interface StartOptions {
  config: ServerConfig;
  token: string;
  /** 测试可注入已启动的引擎；不传则按配置创建并启动 */
  engine?: KataGoEngine;
  log?: (line: string) => void;
}

function authorized(req: IncomingMessage, token: string): boolean {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const got = Buffer.from(header.slice(7));
  const want = Buffer.from(token);
  return got.length === want.length && timingSafeEqual(got, want);
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

export async function startGosoulServer(options: StartOptions): Promise<StartedServer> {
  const problems = validateConfig(options.config);
  if (problems.length) throw new Error(`配置不完整：\n- ${problems.join('\n- ')}`);
  const log = options.log ?? (() => {});

  const engine = options.engine ?? new KataGoEngine(options.config.katago);
  if (engine.state !== 'ready') await engine.start();

  const service = new GoGameService({
    engine,
    ...(options.config.game?.sgf ? { sgf: options.config.game.sgf } : {}),
    ...(options.config.game?.komi !== undefined ? { komi: options.config.game.komi } : {}),
    ...(options.config.live ? { live: options.config.live } : {}),
    autoAnalyze: options.config.autoAnalyze !== false,
    ...(options.config.katago.modelPath ? { modelLabel: options.config.katago.modelPath.split('/').pop() } : {}),
    onError: (error) => log(`实时分析失败：${error instanceof Error ? error.message : String(error)}`),
  });

  const primary = createNodeHttpHandler(service.rpc, { path: RPC_PATH, pollTimeoutMs: 20_000 });
  const legacy = createNodeHttpHandler(service.rpc, { path: LEGACY_RPC_PATH, pollTimeoutMs: 20_000 });

  const server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname === HEALTH_PATH) {
        json(res, 200, { ok: true, state: engine.state, version: '0.1.0' });
        return;
      }
      if (url.pathname !== RPC_PATH && url.pathname !== LEGACY_RPC_PATH) {
        json(res, 404, { ok: false, error: 'not found' });
        return;
      }
      if (!authorized(req, options.token)) {
        res.statusCode = 401;
        res.setHeader('www-authenticate', 'Bearer');
        res.end('unauthorized');
        return;
      }
      const handled = await (url.pathname === RPC_PATH ? primary : legacy)(req, res);
      if (!handled) json(res, 404, { ok: false, error: 'not found' });
    })().catch((error: unknown) => {
      if (!res.headersSent) json(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
      else res.end();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.config.port ?? DEFAULT_PORT, options.config.host ?? DEFAULT_HOST, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address() as AddressInfo;
  const host = options.config.host ?? DEFAULT_HOST;
  const url = `http://${host}:${address.port}`;
  log(`GoSoul 服务已启动：${url}（RPC ${RPC_PATH}，健康 ${HEALTH_PATH}）`);

  return {
    host,
    port: address.port,
    url,
    service,
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      service.dispose();
      await engine.stop();
    },
  };
}
