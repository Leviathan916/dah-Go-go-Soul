/**
 * 浏览器侧 RPC 客户端：唯一标识每个请求、事件订阅、取消、重连同步。
 * 不持有任何 Node 对象，只通过 transport 访问宿主。
 */
import type { GoRpcEvent, GoRpcResponse, RpcTransport } from '@dsh-go/dsh-adapter';
import type { SyncPayload } from './protocol';

export class GoRpcClientError extends Error {
  readonly code: string;
  readonly requestId: string;
  constructor(code: string, message: string, requestId = '') {
    super(message);
    this.name = 'GoRpcClientError';
    this.code = code;
    this.requestId = requestId;
  }
}

export interface CallOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

let counter = 0;

export class GoRpcClient {
  private seq = 0;
  private readonly listeners = new Set<(event: GoRpcEvent) => void>();
  private readonly unsubscribeTransport: () => void;

  constructor(private readonly transport: RpcTransport) {
    this.unsubscribeTransport = transport.subscribe((event) => {
      if (event.seq > this.seq) this.seq = event.seq;
      for (const listener of [...this.listeners]) {
        try { listener(event); } catch { /* 订阅方异常不影响其他订阅 */ }
      }
    });
  }

  get lastSeq(): number { return this.seq; }

  private nextId(): string {
    counter += 1;
    return `r${Date.now().toString(36)}-${counter}-${Math.random().toString(36).slice(2, 8)}`;
  }

  async call<T>(type: string, payload?: unknown, options: CallOptions = {}): Promise<T> {
    const requestId = this.nextId();
    if (options.signal?.aborted) throw new GoRpcClientError('CANCELLED', '请求在发送前已被取消', requestId);

    let locallyCancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onAbort = (): void => { locallyCancelled = true; void this.cancel(requestId); };
    options.signal?.addEventListener('abort', onAbort, { once: true });
    if (options.timeoutMs !== undefined && options.timeoutMs > 0) {
      timer = setTimeout(() => { locallyCancelled = true; void this.cancel(requestId); }, options.timeoutMs);
    }

    try {
      const response: GoRpcResponse = await this.transport.call({ requestId, type, payload });
      if (locallyCancelled) throw new GoRpcClientError('CANCELLED', '请求已取消', requestId);
      if (!response.ok) {
        throw new GoRpcClientError(response.error?.code ?? 'RPC_ERROR', response.error?.message ?? 'RPC 失败', requestId);
      }
      return response.payload as T;
    } finally {
      if (timer) clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    }
  }

  /** 取消宿主侧某个在途请求（fire-and-forget）。 */
  async cancel(targetRequestId: string): Promise<void> {
    try {
      await this.transport.call({ requestId: this.nextId(), type: 'cancel', payload: { targetRequestId } });
    } catch {
      // 断线时取消失败：宿主会因连接/查询超时自行清理
    }
  }

  subscribe(listener: (event: GoRpcEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** 断线重连：拉回完整棋谱、快照、评估缓存与事件序号。 */
  async sync(sinceSeq = this.seq): Promise<SyncPayload> {
    return this.call<SyncPayload>('sync', { sinceSeq });
  }

  close(): void {
    this.unsubscribeTransport();
    this.listeners.clear();
    this.transport.close?.();
  }
}
