/**
 * GoSoul RPC v1 客户端。
 *
 * 只依赖 fetch：浏览器、Node、WebView 都能用。
 * 宿主侧对应 /api/gosoul/rpc（DSH 内嵌或 standalone service-server）。
 */
export interface RpcEvent {
  seq: number;
  type: string;
  payload: unknown;
  analysisRevision: number;
}

export class GosoulRpcError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'GosoulRpcError';
    this.code = code;
  }
}

export interface GosoulClientOptions {
  /** 默认同源 /api/gosoul/rpc */
  endpoint?: string;
  /** standalone 服务的 Bearer token；DSH 内嵌时留空 */
  token?: string;
  fetchImpl?: typeof fetch;
  pollMs?: number;
  timeoutMs?: number;
}

export interface GosoulClient {
  readonly endpoint: string;
  call<T>(type: string, payload?: unknown): Promise<T>;
  subscribe(listener: (event: RpcEvent) => void): () => void;
  close(): void;
}

interface RpcResponse {
  requestId: string;
  ok: boolean;
  payload?: unknown;
  error?: { code: string; message: string; details?: unknown };
}

let counter = 0;

export function createGosoulClient(options: GosoulClientOptions = {}): GosoulClient {
  const endpoint = options.endpoint ?? '/api/gosoul/rpc';
  const fetchImpl = (options.fetchImpl ?? fetch).bind(globalThis);
  const pollMs = options.pollMs ?? 40;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.token) headers.authorization = `Bearer ${options.token}`;

  let seq = 0;
  let closed = false;
  let polling = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<(event: RpcEvent) => void>();

  const dispatch = (events: RpcEvent[]): void => {
    for (const event of events) {
      if (event.seq <= seq) continue;
      seq = event.seq;
      for (const listener of [...listeners]) {
        try { listener(event); } catch { /* 订阅方异常不影响其他订阅 */ }
      }
    }
  };

  const poll = async (): Promise<void> => {
    if (closed || polling) return;
    polling = true;
    try {
      const response = await fetchImpl(`${endpoint}?since=${seq}`, { headers });
      if (response.ok) {
        const body = await response.json() as { events?: RpcEvent[] };
        dispatch(Array.isArray(body.events) ? body.events : []);
      }
    } catch { /* 下一轮重连；完整状态由 sync 拉回 */ }
    finally {
      polling = false;
      if (!closed) timer = setTimeout(() => { void poll(); }, pollMs);
    }
  };

  return {
    endpoint,
    async call<T>(type: string, payload?: unknown): Promise<T> {
      if (closed) throw new GosoulRpcError('CLOSED', '客户端已关闭');
      const requestId = `gs-${Date.now().toString(36)}-${++counter}-${Math.random().toString(36).slice(2, 6)}`;
      const controller = new AbortController();
      const timerId = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({ requestId, type, payload }),
          signal: controller.signal,
        });
        if (!response.ok) throw new GosoulRpcError('HTTP_ERROR', `HTTP ${response.status}`);
        const body = await response.json() as RpcResponse;
        if (!body.ok) throw new GosoulRpcError(body.error?.code ?? 'RPC_ERROR', body.error?.message ?? '请求失败');
        return body.payload as T;
      } finally {
        clearTimeout(timerId);
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      if (!timer && !closed) void poll();
      return () => { listeners.delete(listener); };
    },
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      listeners.clear();
    },
  };
}
