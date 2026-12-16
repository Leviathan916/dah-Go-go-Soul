/**
 * 长任务单飞存储（框架无关，可配合 React 的 useSyncExternalStore）。
 *
 * 解决：整盘关键手这类长任务的状态放在组件本地 → 切标签即卸载 → 进度/结果丢失，
 * 切回来又重新发起请求（服务端若按 lane 顶替，还会把上一次的计算顶掉，等于从头再来）。
 *
 * 约定：
 *  - 状态活在组件之外；组件只订阅 / 取消订阅，卸载不影响任务；
 *  - 同 key 运行中再次 start → 复用同一个 Promise，不重复请求；已成功且未 force → 直接复用结果；
 *  - 失败 / 取消 / 重新运行期间，保留上一次成功结果（result 不清空）；
 *  - 迟到的完成回调（任务已被取消 / 顶替 / 丢弃）一律忽略，不会改状态。
 */
export type TaskStatus = 'idle' | 'running' | 'success' | 'error' | 'cancelled';
export interface TaskProgress { phase: string; done: number; total: number }
export interface TaskError { code?: string; message: string }

export interface TaskState<T> {
  key: string;
  requestId: number;
  status: TaskStatus;
  progress: TaskProgress | null;
  /** 最近一次成功的结果（失败 / 取消 / 重跑期间保留） */
  result: T | null;
  resultAt: number | null;
  error: TaskError | null;
  startedAt: number | null;
}

export interface RunContext {
  signal: AbortSignal;
  requestId: number;
  report(p: TaskProgress): void;
}
export type Runner<T> = (ctx: RunContext) => Promise<T>;

interface Entry<T> { state: TaskState<T>; controller: AbortController; promise: Promise<TaskState<T>> }

const IDLE: TaskState<never> = Object.freeze({
  key: '', requestId: 0, status: 'idle', progress: null, result: null, resultAt: null, error: null, startedAt: null,
}) as TaskState<never>;

export class TaskStore<T> {
  private entries = new Map<string, Entry<T>>();
  private listeners = new Set<() => void>();
  private nextId = 1;
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(opts: { maxEntries?: number; now?: () => number } = {}) {
    this.maxEntries = opts.maxEntries ?? 20;
    this.now = opts.now ?? Date.now;
  }

  /** 状态对象在变化前保持同一引用，可直接用于 useSyncExternalStore 的 getSnapshot */
  getState(key: string): TaskState<T> { return this.entries.get(key)?.state ?? (IDLE as TaskState<T>); }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  /** 永不 reject：结果通过返回的状态判断 */
  start(key: string, run: Runner<T>, opts: { force?: boolean } = {}): Promise<TaskState<T>> {
    const existing = this.entries.get(key);
    if (existing && !opts.force) {
      if (existing.state.status === 'running') return existing.promise;
      if (existing.state.status === 'success') return Promise.resolve(existing.state);
    }
    if (existing?.state.status === 'running') existing.controller.abort(); // force：顶替旧任务

    const requestId = this.nextId++;
    const controller = new AbortController();
    const prev = existing?.state;
    const entry: Entry<T> = {
      controller,
      state: { key, requestId, status: 'running', progress: null, result: prev?.result ?? null, resultAt: prev?.resultAt ?? null, error: null, startedAt: this.now() },
      promise: undefined as unknown as Promise<TaskState<T>>,
    };
    this.entries.delete(key); // 重新插入以更新 LRU 顺序
    this.entries.set(key, entry);

    const current = () => { const e = this.entries.get(key); return !!e && e.state.requestId === requestId && e.state.status === 'running'; };
    const ctx: RunContext = { signal: controller.signal, requestId, report: (p) => { if (current()) this.patch(key, { progress: { ...p } }); } };

    entry.promise = (async () => {
      try {
        const result = await run(ctx);
        if (current()) this.patch(key, { status: 'success', result, resultAt: this.now(), progress: null, error: null });
      } catch (e) {
        if (current()) {
          const err = e as { code?: string; message?: string };
          this.patch(key, { status: 'error', progress: null, error: { code: err?.code, message: err?.message ?? String(e) } });
        }
      }
      // The key may already refer to another generation.
      if (entry.state.status === 'running') return { ...entry.state, status: 'cancelled', progress: null };
      return entry.state;
    })();

    this.evict();
    this.emit();
    return entry.promise;
  }

  /** 取消：立即切到 cancelled（保留上次成功结果），并通知 runner 的 AbortSignal */
  cancel(key: string): boolean {
    const e = this.entries.get(key);
    if (!e || e.state.status !== 'running') return false;
    e.controller.abort();
    this.patch(key, { status: 'cancelled', progress: null });
    return true;
  }

  /** 丢弃满足条件的任务（例如棋局世代变化后丢弃旧棋局的全部报告），运行中的先取消 */
  dropWhere(pred: (key: string, state: TaskState<T>) => boolean): number {
    let n = 0;
    for (const [key, e] of [...this.entries]) {
      if (!pred(key, e.state)) continue;
      if (e.state.status === 'running') e.controller.abort();
      this.entries.delete(key);
      n++;
    }
    if (n) this.emit();
    return n;
  }

  private patch(key: string, change: Partial<TaskState<T>>): void {
    const e = this.entries.get(key);
    if (!e) return;
    e.state = { ...e.state, ...change };
    this.evict();
    this.emit();
  }

  private evict(): void {
    while (this.entries.size > this.maxEntries) {
      const victim = [...this.entries].find(([, e]) => e.state.status !== 'running');
      if (!victim) return; // 全在运行：不驱逐
      this.entries.delete(victim[0]);
    }
  }

  private emit(): void { for (const l of [...this.listeners]) l(); }
}
