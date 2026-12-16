/**
 * 把浏览器侧 RPC 挂到 DSH 的 Web 路由上。
 *
 * 安全边界（与 dsh-bili-scroll 同一套做法）：
 *  1. 先过 DSH 自己的信任栅栏 `connection.requestRejection({ headers })`；
 *  2. 栅栏不可用时，退回到“本机回环 + 同源”检查。
 * 只读 GET（长轮询事件）与写 POST 都走同一路径，所以两道都要过。
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { appendFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createNodeHttpHandler } from '@gosoul/dsh-adapter';
import type { GoRpcHost } from './host';

interface WebServerLike {
  register(route: {
    kind: 'exact' | 'prefix';
    path: string;
    handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
  }): () => void;
}

interface ConnectionLike {
  requestRejection(request: { headers: Record<string, string | string[] | undefined> }): unknown;
}

export const GO_RPC_PATH = '/api/go-katago/rpc';
export const GO_DIAG_PATH = '/api/go-katago/diag';
export const GO_SOUL_RPC_PATH = '/api/gosoul/rpc';
const DIAG_LOG = process.env.DSH_GO_BOOT_LOG ?? join(homedir(), '.dsh-gosoul-boot.log');

function sameOriginOk(req: IncomingMessage): boolean {
  try {
    const host = String(req.headers.host || '');
    if (!host) return true; // 没有 Host 头 = 非浏览器请求
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host)) return false;
    const pick = String(req.headers.origin || req.headers.referer || '');
    if (!pick) return true; // 本机脚本/宿主内部请求
    try {
      const url = new URL(pick);
      const authority = String(url.host || '').toLowerCase();
      if (authority && authority === host.toLowerCase()) return true;
      const defaultPort = url.protocol === 'https:' ? '443' : '80';
      return `${url.hostname}:${(url.port || defaultPort)}`.toLowerCase() === host.toLowerCase();
    } catch { return false; }
  } catch { return false; }
}

function findService<T>(ctx: unknown, name: string): T | undefined {
  const c = ctx as { get?: (key: string) => unknown } & Record<string, unknown>;
  try { const found = c.get?.(name); if (found) return found as T; } catch { /* 服务未注入，继续找属性 */ }
  try { return (c[name] as T | undefined); } catch { return undefined; }
}

/**
 * 注册路由。返回 disposer；宿主没有 Web 服务时返回 undefined（桌面/纯命令行组合）。
 */
export function mountGoRpcBridge(ctx: unknown, host: GoRpcHost): (() => void) | undefined {
  const webServer = findService<WebServerLike>(ctx, 'webServer');
  if (!webServer || typeof webServer.register !== 'function') return undefined;
  const connection = findService<ConnectionLike>(ctx, 'connection');
  const handler = createNodeHttpHandler(host, { path: GO_RPC_PATH, pollTimeoutMs: 20_000 });
  const soulHandler = createNodeHttpHandler(host, { path: GO_SOUL_RPC_PATH, pollTimeoutMs: 20_000 });

  const rejectOrStatus = (req: IncomingMessage): number => {
    if (connection && typeof connection.requestRejection === 'function') {
      try {
        const rejection = connection.requestRejection({ headers: req.headers });
        if (rejection !== undefined && rejection !== null && rejection !== false) {
          if (typeof rejection === 'number') return rejection;
          if (typeof rejection === 'object' && typeof (rejection as { status?: unknown }).status === 'number') {
            return (rejection as { status: number }).status;
          }
          return 403;
        }
        return 0;
      } catch {
        return 403;
      }
    }
    return 0;
  };

  const send = (res: ServerResponse, status: number, body: unknown): void => {
    const text = JSON.stringify(body);
    res.statusCode = status;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.end(text);
  };

  const diag = webServer.register({
    kind: 'exact',
    path: GO_DIAG_PATH,
    handler: async (req, res) => {
      if (rejectOrStatus(req) !== 0 || !sameOriginOk(req)) { res.statusCode = 403; res.end(); return; }
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (chunk: string) => { if (body.length < 4000) body += chunk; });
      req.on('end', () => {
        try { appendFileSync(DIAG_LOG, `${new Date().toISOString()} [client] ${body}\n`); } catch { /* 忽略 */ }
        res.statusCode = 204;
        res.end();
      });
    },
  });
  const unmountSoul = webServer.register({
    kind: 'exact',
    path: GO_SOUL_RPC_PATH,
    handler: async (req, res) => {
      const status = rejectOrStatus(req);
      if (status !== 0) { send(res, status, { ok: false, error: '无权访问' }); return; }
      if (!sameOriginOk(req)) { send(res, 403, { ok: false, error: '只接受本机同源请求' }); return; }
      const handled = await soulHandler(req, res);
      if (!handled) send(res, 404, { ok: false, error: '没有这条 RPC 路径' });
    },
  });
  const unmount = webServer.register({
    kind: 'exact',
    path: GO_RPC_PATH,
    handler: async (req, res) => {
      const status = rejectOrStatus(req);
      if (status !== 0) { send(res, status, { ok: false, error: '无权访问' }); return; }
      if (!sameOriginOk(req)) { send(res, 403, { ok: false, error: '只接受本机同源请求' }); return; }
      const handled = await handler(req, res);
      if (!handled) send(res, 404, { ok: false, error: '没有这条 RPC 路径' });
    },
  });
  return () => { diag(); unmountSoul(); unmount(); };
}
