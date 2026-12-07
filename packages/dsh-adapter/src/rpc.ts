/**
 * 传输无关的 RPC 契约与两种传输实现（整改手册任务 9）。
 *
 * - 协议本身只依赖纯 JSON 结构，不假设 DSH 提供任何 RPC API；
 * - `createMemoryTransport` 用于同进程/测试；
 * - `createHttpTransport`（浏览器侧 fetch + 轮询）与 `createNodeHttpHandler`
 *   （Node 侧挂到任意 http.Server）用于 DSH Web：服务端挂一个路由，前端用 fetch。
 *
 * 权威状态只存在于服务端（Game 的所有者）；前端只持有快照缓存。
 */

import type { IncomingMessage, ServerResponse } from 'node:http';

export interface GoRpcRequest {
  requestId: string;
  type: string;
  payload?: unknown;
}

export interface GoRpcErrorPayload {
  code: string;
  message: string;
  details?: unknown;
}

export interface GoRpcResponse {
  requestId: string;
  ok: boolean;
  payload?: unknown;
  error?: GoRpcErrorPayload;
}

export interface GoRpcEvent {
  seq: number;
  type: string;
  payload: unknown;
  /** 产生事件时的 Game.analysisRevision（评估/快照的配置版本） */
  analysisRevision: number;
}

export interface RpcTransport {
  call(request: GoRpcRequest): Promise<GoRpcResponse>;
  subscribe(listener: (event: GoRpcEvent) => void): () => void;
  close?(): void;
}

export interface RpcHostLike {
  handle(request: GoRpcRequest): Promise<GoRpcResponse>;
  subscribe(listener: (event: GoRpcEvent) => void): () => void;
}

export interface RpcPollHostLike extends RpcHostLike {
  /** 长轮询：等待 seq > afterSeq 的下一个事件；超时返回 null */
  waitForEvent(afterSeq: number, timeoutMs: number): Promise<GoRpcEvent | null>;
}

export function ok(requestId: string, payload?: unknown): GoRpcResponse {
  return payload === undefined ? { requestId, ok: true } : { requestId, ok: true, payload };
}

export function fail(requestId: string, code: string, message: string, details?: unknown): GoRpcResponse {
  return { requestId, ok: false, error: details === undefined ? { code, message } : { code, message, details } };
}

/** 同进程传输：客户端直接调用 host.handle / host.subscribe。 */
export function createMemoryTransport(host: RpcHostLike): RpcTransport {
  return {
    call: (request) => host.handle(request),
    subscribe: (listener) => host.subscribe(listener),
  };
}

export interface HttpTransportOptions {
  /** 例如 https://host/api/go-rpc 或同源相对路径 /api/go-rpc */
  endpoint: string;
  fetchImpl?: typeof fetch;
  /** 事件轮询间隔（毫秒） */
  pollMs?: number;
}

/**
 * 浏览器/Node 通用：POST JSON 发请求，GET ?since=seq 轮询事件。
 * 断线时调用方重建 transport 与 client，再用 sync 拉回完整状态。
 */
export function createHttpTransport(options: HttpTransportOptions): RpcTransport {
  const endpoint = options.endpoint;
  const fetchImpl = options.fetchImpl ?? fetch;
  const pollMs = options.pollMs ?? 250;
  let disposed = false;
  let polling = false;
  let lastSeq = 0;
  const listeners = new Set<(event: GoRpcEvent) => void>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const dispatch = (events: GoRpcEvent[]): void => {
    for (const event of events) {
      if (event.seq <= lastSeq) continue;
      lastSeq = event.seq;
      for (const listener of [...listeners]) {
        try { listener(event); } catch { /* 订阅方异常不影响其他订阅 */ }
      }
    }
  };

  const poll = async (): Promise<void> => {
    if (disposed || polling) return;
    polling = true;
    try {
      const response = await fetchImpl(`${endpoint}?since=${lastSeq}`);
      if (response.ok) {
        const body = await response.json() as { events?: GoRpcEvent[] };
        dispatch(Array.isArray(body.events) ? body.events : []);
      }
    } catch {
      // 网络错误：下一轮继续；重连后的完整状态由 sync 负责
    } finally {
      polling = false;
      if (!disposed) timer = setTimeout(() => void poll(), pollMs);
    }
  };

  return {
    async call(request) {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
      });
      if (!response.ok) {
        return fail(request.requestId, 'HTTP_ERROR', `HTTP ${response.status}`);
      }
      return await response.json() as GoRpcResponse;
    },
    subscribe(listener) {
      listeners.add(listener);
      if (!timer && !disposed) void poll();
      return () => { listeners.delete(listener); };
    },
    close() {
      disposed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      listeners.clear();
    },
  };
}

export interface NodeHttpHandlerOptions {
  /** 路由路径，默认 /api/go-rpc */
  path?: string;
  /** 长轮询等待上限，默认 25s */
  pollTimeoutMs?: number;
  maxBodyBytes?: number;
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * Node 侧 HTTP 处理器：POST 请求走 host.handle；GET ?since=seq 长轮询事件。
 * 返回 true 表示该请求已被处理（未匹配路径时返回 false，交还给宿主路由）。
 */
export function createNodeHttpHandler(
  host: RpcPollHostLike,
  options: NodeHttpHandlerOptions = {},
): (req: IncomingMessage, res: ServerResponse) => Promise<boolean> {
  const path = options.path ?? '/api/go-rpc';
  const pollTimeoutMs = options.pollTimeoutMs ?? 25_000;
  const maxBodyBytes = options.maxBodyBytes ?? 1_000_000;

  const sendJson = (res: ServerResponse, status: number, body: unknown): void => {
    const text = JSON.stringify(body);
    res.statusCode = status;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.end(text);
  };

  return async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== path) return false;

    if (req.method === 'GET') {
      const since = Number(url.searchParams.get('since') ?? '0');
      const event = await host.waitForEvent(Number.isFinite(since) ? since : 0, pollTimeoutMs);
      sendJson(res, 200, { events: event ? [event] : [] });
      return true;
    }

    if (req.method === 'POST') {
      try {
        const body = JSON.parse(await readBody(req, maxBodyBytes)) as GoRpcRequest;
        if (typeof body?.requestId !== 'string' || typeof body?.type !== 'string') {
          sendJson(res, 400, fail(String(body?.requestId ?? ''), 'BAD_REQUEST', 'requestId/type 必填'));
          return true;
        }
        sendJson(res, 200, await host.handle(body));
      } catch (error) {
        sendJson(res, 400, fail('', 'BAD_REQUEST', (error as Error).message));
      }
      return true;
    }

    res.statusCode = 405;
    res.end();
    return true;
  };
}
