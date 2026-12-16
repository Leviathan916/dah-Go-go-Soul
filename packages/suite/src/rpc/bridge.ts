/**
 * 把浏览器侧 RPC 挂到 DSH 的 Web 路由上。
 *
 * 安全边界（与 dsh-bili-scroll 同一套做法）：
 *  1. 先过 DSH 自己的信任栅栏 `connection.requestRejection({ headers })`；
 *  2. 认证通过后仍要求本机回环 + 同源；栅栏缺失或异常时拒绝访问。
 * 只读 GET（长轮询事件）与写 POST 都走同一路径，所以两道都要过。
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { appendFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createNodeHttpHandler } from '@gosoul/dsh-adapter';
import type { GoRpcHost } from './host';
import { navigationPages, existingNavigationPages, NAVIGATION_OPEN_HEADER, NAVIGATION_RECOVER_HEADER, NAVIGATION_REAP_HEADER, NAVIGATION_HEADER, peerTerminated, type NavigationPeer } from './navigation-pages';

interface WebServerLike {
  register(route: {
    kind: 'exact' | 'prefix';
    path: string;
    handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
  }): () => void;
}

interface ConnectionLike {
  requestRejection(request: { headers: Record<string, string | string[] | undefined> }): unknown;
  admit?(request: { headers: Record<string, string | string[] | undefined> }): unknown;
}

export const GO_RPC_PATH = '/api/go-katago/rpc';
export const GO_DIAG_PATH = '/api/go-katago/diag';
export const GO_SOUL_RPC_PATH = '/api/gosoul/rpc';
export const GO_NAVIGATION_PATH = '/api/gosoul/navigation';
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

// The new capability route is narrower than the legacy compatibility route:
// require an actual loopback peer and an explicit matching browser Origin.
function navigationOriginOk(req: IncomingMessage): boolean {
  const peer = req.socket.remoteAddress;
  const origin = req.headers.origin;
  if (!peer || !/^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(peer) ||
      typeof origin !== 'string' || !req.headers.host || !sameOriginOk(req)) return false;
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return false;
  try { const u = new URL(origin); return ['http:', 'https:'].includes(u.protocol) && u.origin === origin; } catch { return false; }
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
  let pages = existingNavigationPages(host);
  const soulHandler = createNodeHttpHandler(host, { path: GO_SOUL_RPC_PATH, pollTimeoutMs: 20_000,
    navigationSubject: req => {
      if (!navigationOriginOk(req)) return undefined;
      // Re-admit after the asynchronous body read, not just at route entry.
      const admission = navigationAdmission(req);
      return 'peer' in admission ? pages?.subject(req, admission.peer) : undefined;
    } });

  const rejectOrStatus = (req: IncomingMessage): number => {
    // DSH 0.2.2-rc.5: undefined is the only successful admission result.
    // A missing service, unexpected result or exception is not authentication.
    try {
      if (!connection || typeof connection.requestRejection !== 'function') return 503;
      const rejection = connection.requestRejection({ headers: req.headers });
      if (rejection === undefined) return 0;
      if (rejection === 401 || rejection === 403) return rejection;
      return 503;
    } catch {
      return 503;
    }
  };

  // DSH rc.5 admits a server-issued Peer, not a caller-chosen account or
  // cookie string. Browser connections share one owner Peer; API Peers do not.
  // Never fall back to a host-wide identity when the identity API is unavailable.
  function navigationAdmission(req: IncomingMessage): { peer: NavigationPeer } | { status: number } {
    try {
      if (!connection || typeof connection.admit !== 'function') return { status: 503 };
      const admission = connection.admit({ headers: req.headers });
      if (!admission || typeof admission !== 'object') return { status: 503 };
      if ('rejection' in admission) {
        if ('peer' in admission) return { status: 503 };
        return { status: admission.rejection === 401 || admission.rejection === 403 ? admission.rejection : 503 };
      }
      if (!('peer' in admission)) return { status: 503 };
      const peer = admission.peer as { id?: unknown; principal?: { kind?: unknown }; signal?: unknown } | undefined;
      if (!peer || typeof peer.id !== 'string' || !peer.id || peer.id.length > 256 || typeof peer.principal?.kind !== 'string') return { status: 503 };
      if (peer.principal.kind !== 'owner') return { status: 403 };
      if (!(peer.signal instanceof AbortSignal)) return { status: 503 };
      if (peerTerminated(peer.signal)) return { status: 401 };
      return { peer: { id: peer.id, signal: peer.signal } };
    } catch { return { status: 503 }; }
  }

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
      const status = rejectOrStatus(req);
      if (status !== 0 || !sameOriginOk(req)) { send(res, status || 403, { ok: false, error: '无权访问' }); return; }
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
  const unmountNavigation = webServer.register({
    kind: 'exact', path: GO_NAVIGATION_PATH,
    handler: (req, res) => {
      const status = rejectOrStatus(req);
      if (status !== 0) { send(res, status, { ok: false, error: '无权访问' }); return; }
      if (!navigationOriginOk(req)) { send(res, 403, { ok: false, error: '导航需要本机同源页面' }); return; }
      const admission = navigationAdmission(req);
      if ('status' in admission) { send(res, admission.status, { ok: false, error: '无法确认导航身份或权限' }); return; }
      if (req.method === 'POST' && req.headers[NAVIGATION_REAP_HEADER] !== undefined) {
        if (req.headers[NAVIGATION_RECOVER_HEADER] !== undefined || req.headers[NAVIGATION_OPEN_HEADER] !== undefined || req.headers[NAVIGATION_HEADER] !== undefined) {
          send(res, 400, { ok: false, error: '无效回收请求' }); return;
        }
        if (req.headers[NAVIGATION_REAP_HEADER] !== host.streamBoot) {
          send(res, 409, { ok: false, error: '宿主已变化，请重新同步' }); return;
        }
        try {
          const result = pages?.reapTerminated();
          if (!result?.released) send(res, 409, { ok: false, error: '暂无可安全回收的已终止页面' });
          else send(res, 200, { ok: true, ...result });
        } catch { send(res, 503, { ok: false, error: '页面回收暂不可用' }); }
      } else if (req.method === 'POST' && req.headers[NAVIGATION_RECOVER_HEADER] !== undefined) {
        // Same authenticated Peer as grant; no caller-supplied owner or command ID.
        if (req.headers[NAVIGATION_OPEN_HEADER] !== undefined || req.headers[NAVIGATION_HEADER] !== undefined) {
          send(res, 400, { ok: false, error: '无效恢复请求' }); return;
        }
        if (req.headers[NAVIGATION_RECOVER_HEADER] !== host.streamBoot) {
          send(res, 409, { ok: false, error: '宿主已变化，请重新同步' }); return;
        }
        try {
          const result = pages?.recover(admission.peer);
          if (!result?.released) send(res, 409, { ok: false, error: '当前身份暂无可安全释放的超期页面' });
          else send(res, 200, { ok: true, ...result });
        } catch { send(res, 503, { ok: false, error: '页面恢复暂不可用' }); }
      } else if (req.method === 'POST' && req.headers[NAVIGATION_OPEN_HEADER] === '1') {
        try {
          pages ??= navigationPages(host);
          const grant = pages.open(admission.peer);
          send(res, grant ? 200 : 409, grant ?? { ok: false, error: '导航页面容量已满，未确认记录不会自动清除', reapTerminated: pages.canReapTerminated() });
        } catch { send(res, 503, { ok: false, error: '可靠导航暂不可用' }); }
      } else if (req.method === 'DELETE') {
        const empty = pages?.close(req, admission.peer);
        send(res, empty === undefined ? 404 : 200, { ok: empty !== undefined, empty });
      } else send(res, 400, { ok: false, error: '无效导航页面请求' });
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
  return () => { pages?.sealAll(); unmountNavigation(); diag(); unmountSoul(); unmount(); };
}
