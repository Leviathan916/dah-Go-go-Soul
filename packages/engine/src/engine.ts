import { EventEmitter } from 'node:events';
import { EvaluationValidationError, validateEvaluation, type Evaluation, type PositionSpec } from '@gosoul/core';
import { buildArgs, resolveConfig } from './config';
import { KataGoError } from './errors';
import { KataGoProcess, type ExitInfo, type SpawnFn } from './process';
import { buildQuery, normalizeAnalysis, parseLine, type QueryParams } from './protocol';
import type {
  AnalysisEngine, AnalyzeOptions, AnalyzeTurnsOptions, EngineState, HealthInfo, KataGoConfig,
} from './types';

export interface EngineEvents {
  state: [state: EngineState, previous: EngineState];
  log: [level: 'info' | 'warn' | 'error', message: string];
  restart: [count: number, reason: string];
  stderr: [line: string];
}

interface Rec {
  id: string;
  seq: number;
  spec: PositionSpec;
  turns: number[];
  params: QueryParams;
  topN?: number;
  priority: number;
  lane?: string;
  expected: number;
  results: Map<number, Evaluation>;
  attempts: number;
  state: 'delayed' | 'pending' | 'inflight' | 'done';
  resolve: (v: Evaluation[]) => void;
  reject: (e: unknown) => void;
  onPartial?: (ev: Evaluation) => void;
  onTurn?: (turn: number, ev: Evaluation, done: number, total: number) => void;
  cleanups: (() => void)[];
  delayTimer?: NodeJS.Timeout;
  timeoutTimer?: NodeJS.Timeout;
}

interface Waiter { resolve: (p: Record<string, unknown>) => void; reject: (e: unknown) => void; timer: NodeJS.Timeout }


/**
 * KataGo Analysis Engine 的异步客户端：
 *  进程生命周期（启动/健康检查/崩溃重启/优雅退出）+ 本地请求队列（优先级、lane 顶替、防抖、取消）。
 */
export class KataGoEngine extends EventEmitter implements AnalysisEngine {
  readonly config: KataGoConfig;
  private _state: EngineState = 'stopped';
  private proc: KataGoProcess | null = null;
  private seq = 0;
  private generation = 0;
  private launching = false;
  private all = new Set<Rec>();
  private pending: Rec[] = [];
  private inflight = new Map<string, Rec>();
  private waiters = new Map<string, Waiter>();
  private restartTimes: number[] = [];
  private healthTimer: NodeJS.Timeout | null = null;
  private healthFails = 0;
  /** query_version 真实返回的引擎版本；未知时保持空字符串，不伪造 */
  private engineVersion = '';
  private startPromise: Promise<void> | null = null;
  private stopPromise: Promise<void> | null = null;
  private restartTimer: NodeJS.Timeout | null = null;
  readonly stats = { sent: 0, completed: 0, cancelled: 0, restarts: 0 };

  constructor(config: Partial<KataGoConfig> = {}, private readonly spawnFn?: SpawnFn) {
    super();
    this.config = resolveConfig(config);
  }

  override on<K extends keyof EngineEvents>(event: K, listener: (...args: EngineEvents[K]) => void): this {
    return super.on(event, listener as (...a: unknown[]) => void);
  }
  override emit<K extends keyof EngineEvents>(event: K, ...args: EngineEvents[K]): boolean {
    return super.emit(event, ...args);
  }

  get state(): EngineState { return this._state; }
  get pid(): number | undefined { return this.proc?.pid; }
  get queue(): { pending: number; inFlight: number; delayed: number } {
    return { pending: this.pending.length, inFlight: this.inflight.size, delayed: [...this.all].filter((r) => r.state === 'delayed').length };
  }
  private setState(s: EngineState): void {
    if (s === this._state) return;
    const prev = this._state;
    this._state = s;
    this.emit('state', s, prev);
  }
  private log(level: 'info' | 'warn' | 'error', msg: string): void { this.emit('log', level, msg); }

  /* ───────────── 生命周期 ───────────── */
  start(): Promise<void> {
    return this.startInternal(true);
  }

  /**
   * 唯一启动入口。同一时刻只有一个 startPromise；
   * generation 在 stop/手动 start 时递增，旧的启动任务完成后不得再改写状态。
   */
  private startInternal(resetRestartWindow: boolean): Promise<void> {
    if (this.startPromise) return this.startPromise;
    if (this._state === 'ready') return Promise.resolve();
    if (this._state !== 'stopped' && this._state !== 'failed' && this._state !== 'restarting') {
      return Promise.reject(new KataGoError('ENGINE_NOT_READY', `cannot start from state ${this._state}`));
    }
    this.clearRestartTimer();
    const gen = ++this.generation;
    if (resetRestartWindow) this.restartTimes = [];
    this.setState('starting');
    let promise: Promise<void>;
    promise = this.launch().then(
      () => {
        // stop()/restart() 已经让这一代失效：不得把旧进程当成 ready
        if (gen !== this.generation) throw new KataGoError('STOPPED', 'engine stopped during startup');
        this.onReady();
      },
      (e) => {
        if (gen === this.generation) { this.setState('failed'); this.rejectAll(e); }
        throw e;
      },
    ).finally(() => {
      if (this.startPromise === promise) this.startPromise = null;
    });
    this.startPromise = promise;
    return promise;
  }

  private onReady(): void {
    this.healthFails = 0;
    this.setState('ready');
    this.startHealth();
    this.pump();
  }

  /** 启动子进程并等待就绪（stderr 就绪标记，或对 query_version 探针的应答） */
  private launch(): Promise<void> {
    const proc = new KataGoProcess({
      executable: this.config.executable, args: buildArgs(this.config), cwd: this.config.cwd, env: this.config.env,
    }, this.spawnFn);
    this.proc = proc;
    this.launching = true;
    proc.on('line', (l: string) => this.onLine(proc, l));
    proc.on('stderr', (l: string) => this.emit('stderr', l));
    proc.on('error', (e: Error) => this.log('warn', `process error: ${e.message}`));
    proc.on('exit', (info: ExitInfo) => this.onExit(proc, info));

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = (err?: KataGoError) => {
        if (settled) return;
        settled = true; this.launching = false; clearTimeout(timer);
        if (err) { proc.kill(); if (this.proc === proc) this.proc = null; reject(err); } else resolve();
      };
      const timer = setTimeout(() => done(new KataGoError('START_FAILED',
        `KataGo 未在 ${this.config.startupTimeoutMs}ms 内就绪`, { stderr: proc.stderrTail() })), this.config.startupTimeoutMs);
      proc.once('ready', () => done());
      proc.once('probe', () => done());
      proc.once('exit', (info: ExitInfo) => done(new KataGoError('START_FAILED',
        `KataGo 启动阶段退出 (code=${info.code}, signal=${info.signal})\n${proc.stderrTail(10).join('\n')}`, { stderr: proc.stderrTail() })));
      proc.once('error', (e: NodeJS.ErrnoException) => {
        if (e.code === 'ENOENT' || e.code === 'EACCES') done(new KataGoError('START_FAILED', `无法执行 ${this.config.executable}: ${e.message}`));
      });
      try {
        proc.start();
        proc.write(JSON.stringify({ id: 'ready-probe', action: 'query_version' })); // 缓冲在管道里，引擎就绪后会应答
      } catch (e) { done(new KataGoError('START_FAILED', String(e))); }
    });
  }

  stop(): Promise<void> {
    if (this.stopPromise) return this.stopPromise;
    if (this._state === 'stopped' && this.startPromise === null && this.proc === null) return Promise.resolve();

    const gen = ++this.generation; // 旧 generation 立即失效
    this.clearRestartTimer();
    this.setState('stopping');
    this.stopHealth();
    this.rejectAll(new KataGoError('STOPPED', 'engine stopped'));

    const startP = this.startPromise;
    const proc = this.proc;
    this.proc = null;

    let wrapped: Promise<void>;
    const run = (async () => {
      if (proc) await proc.stop(this.config.gracefulStopMs);
      if (startP) await startP.catch(() => undefined); // 启动任务必须收敛，不能留下迟到的状态改写
      if (gen === this.generation) this.setState('stopped');
    })();
    wrapped = run.finally(() => {
      if (this.stopPromise === wrapped) this.stopPromise = null;
    });
    this.stopPromise = wrapped;
    return wrapped;
  }
  /** Cordis 风格别名 */
  dispose(): Promise<void> { return this.stop(); }

  async restart(): Promise<void> { await this.stop(); await this.start(); }

  private rejectAll(err: unknown): void {
    for (const rec of [...this.all]) this.finish(rec, err);
    for (const [id, w] of this.waiters) { clearTimeout(w.timer); w.reject(err); this.waiters.delete(id); }
  }

  private onExit(proc: KataGoProcess, info: ExitInfo): void {
    if (proc !== this.proc || this.launching) return; // 启动阶段由 launch() 处理；旧进程忽略
    this.proc = null;
    this.stopHealth();
    for (const [id, w] of this.waiters) { clearTimeout(w.timer); w.reject(new KataGoError('ENGINE_CRASHED', 'engine exited')); this.waiters.delete(id); }
    const reason = `exit code=${info.code} signal=${info.signal}`;
    this.log('error', `KataGo 意外退出 (${reason})\n${proc.stderrTail(10).join('\n')}`);
    // 在途查询是幂等的：次数没用完就放回队列
    for (const rec of [...this.inflight.values()]) {
      this.inflight.delete(rec.id);
      if (rec.attempts < this.config.maxAttempts) {
        rec.results.clear(); rec.state = 'pending'; this.enqueue(rec, false);
      } else this.finish(rec, new KataGoError('ENGINE_CRASHED', `KataGo 崩溃，查询已重试 ${rec.attempts} 次仍失败 (${reason})`));
    }
    void this.scheduleRestart(reason);
  }

  private scheduleRestart(reason: string): void {
    const gen = this.generation;
    const now = Date.now();
    this.restartTimes = this.restartTimes.filter((t) => now - t < this.config.restartWindowMs);
    if (this.restartTimes.length >= this.config.maxRestarts) {
      this.setState('failed');
      this.rejectAll(new KataGoError('ENGINE_CRASHED', `KataGo 在 ${this.config.restartWindowMs}ms 内崩溃过多，已放弃自动重启 (${reason})`));
      return;
    }
    this.restartTimes.push(now);
    this.stats.restarts++;
    this.setState('restarting');
    this.emit('restart', this.stats.restarts, reason);

    this.clearRestartTimer();
    const delay = Math.min(this.config.restartBackoffMs * 2 ** (this.restartTimes.length - 1), 30_000);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (gen !== this.generation) return; // 期间被 stop()/手动 restart()
      this.startInternal(false).catch((e) => {
        // 只有仍然是“失败”状态才继续自动重试；被 stop/手动 start 接管时由它们负责
        if (this._state !== 'failed') return;
        this.log('error', `重启失败: ${(e as Error).message}`);
        this.scheduleRestart(String((e as Error).message));
      });
    }, delay);
  }

  private clearRestartTimer(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  /* ───────────── 健康检查 ───────────── */
  async health(timeoutMs = this.config.healthTimeoutMs): Promise<HealthInfo> {
    if (this._state !== 'ready') throw new KataGoError('ENGINE_NOT_READY', `engine is ${this._state}`);
    const t0 = Date.now();
    const p = await this.action({ id: `h${++this.seq}`, action: 'query_version' }, timeoutMs);
    const info = {
      version: String(p.version ?? ''), gitHash: String(p.git_hash ?? ''), latencyMs: Date.now() - t0,
      inFlight: this.inflight.size, pending: this.pending.length, restarts: this.stats.restarts,
    };
    if (info.version !== '') this.engineVersion = info.version;
    return info;
  }

  private action(body: { id: string; action: string } & Record<string, unknown>, timeoutMs: number): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiters.delete(body.id); reject(new KataGoError('TIMEOUT', `${body.action} timed out`)); }, timeoutMs);
      this.waiters.set(body.id, { resolve, reject, timer });
      if (!this.proc?.write(JSON.stringify(body))) {
        clearTimeout(timer); this.waiters.delete(body.id);
        reject(new KataGoError('ENGINE_NOT_READY', 'engine stdin not writable'));
      }
    });
  }

  private startHealth(): void {
    this.stopHealth();
    const every = this.config.healthCheckIntervalMs;
    if (!every) return;
    this.healthTimer = setInterval(() => {
      if (this._state !== 'ready') return;
      this.health().then(() => { this.healthFails = 0; }, () => {
        if (this._state !== 'ready') return; // 已被 stop/restart 接管
        if (++this.healthFails >= 2) {
          this.log('error', '连续两次健康检查失败，判定引擎卡死，强制重启');
          this.healthFails = 0;
          this.proc?.kill(); // 触发 exit → 崩溃重启流程
        }
      });
    }, every);
    this.healthTimer.unref();
  }
  private stopHealth(): void { if (this.healthTimer) clearInterval(this.healthTimer); this.healthTimer = null; }

  /* ───────────── 请求队列 ───────────── */
  analyze(spec: PositionSpec, opts: AnalyzeOptions = {}): Promise<Evaluation> {
    return this.submit(spec, [spec.moves.length], opts, opts).then((r) => r[0]!);
  }

  analyzeTurns(spec: PositionSpec, turns: number[], opts: AnalyzeTurnsOptions = {}): Promise<Evaluation[]> {
    if (turns.length === 0) return Promise.resolve([]);
    return this.submit(spec, turns, opts, { onTurn: opts.onTurn });
  }

  private submit(
    spec: PositionSpec, turns: number[], o: AnalyzeOptions | AnalyzeTurnsOptions,
    hooks: { onPartial?: (ev: Evaluation) => void; onTurn?: Rec['onTurn']; debounceMs?: number },
  ): Promise<Evaluation[]> {
    return new Promise<Evaluation[]>((resolve, reject) => {
      if (this._state === 'stopped' || this._state === 'stopping' || this._state === 'failed')
        return reject(new KataGoError('ENGINE_NOT_READY', `engine is ${this._state}`));
      const ao = o as AnalyzeOptions;
      const params: QueryParams = {
        maxVisits: o.maxVisits ?? this.config.defaultMaxVisits,
        includeOwnership: o.includeOwnership,
        analysisPVLen: o.analysisPVLen ?? this.config.defaultPVLen,
        priority: o.priority,
        reportDuringSearchEvery: ao.reportDuringSearchEvery,
        overrideSettings: o.overrideSettings,
        allowMoves: o.allowMoves,
      };
      try { buildQuery('probe', spec, turns, params); } catch (e) { return reject(e); } // 提前校验，错误即时抛出
      if (o.signal?.aborted) return reject(new KataGoError('CANCELLED', 'aborted before start'));

      const seq = ++this.seq;
      const rec: Rec = {
        id: `q${seq}`, seq, spec, turns, params, topN: o.topN, priority: o.priority ?? 0, lane: o.lane,
        expected: turns.length, results: new Map(), attempts: 0, state: 'pending',
        resolve, reject, onPartial: hooks.onPartial, onTurn: hooks.onTurn, cleanups: [],
      };
      if (o.signal) {
        const onAbort = () => this.cancel(rec, new KataGoError('CANCELLED', 'aborted'));
        o.signal.addEventListener('abort', onAbort, { once: true });
        rec.cleanups.push(() => o.signal!.removeEventListener('abort', onAbort));
      }
      if (o.timeoutMs) rec.timeoutTimer = setTimeout(() => this.cancel(rec, new KataGoError('TIMEOUT', `query exceeded ${o.timeoutMs}ms`)), o.timeoutMs);

      if (rec.lane) for (const other of [...this.all]) if (other.lane === rec.lane) this.cancel(other, new KataGoError('SUPERSEDED', `superseded in lane ${rec.lane}`));
      this.all.add(rec);
      const debounce = hooks.debounceMs ?? 0;
      if (debounce > 0) {
        rec.state = 'delayed';
        rec.delayTimer = setTimeout(() => { if (rec.state === 'delayed') { rec.state = 'pending'; this.enqueue(rec); } }, debounce);
      } else this.enqueue(rec);
    });
  }

  private enqueue(rec: Rec, pump = true): void {
    let i = this.pending.length;
    while (i > 0 && this.pending[i - 1]!.priority < rec.priority) i--; // 优先级高者在前，同级先来先服务
    this.pending.splice(i, 0, rec);
    if (pump) this.pump();
  }

  private pump(): void {
    if (this._state !== 'ready' || !this.proc) return;
    while (this.inflight.size < this.config.maxInFlight && this.pending.length) {
      const rec = this.pending.shift()!;
      rec.state = 'inflight';
      rec.attempts++;
      this.inflight.set(rec.id, rec);
      this.stats.sent++;
      let ok = false;
      try { ok = this.proc!.write(JSON.stringify(buildQuery(rec.id, rec.spec, rec.turns, rec.params))); } catch (e) { this.finish(rec, e); continue; }
      if (!ok) { this.inflight.delete(rec.id); rec.state = 'pending'; rec.attempts--; this.stats.sent--; this.pending.unshift(rec); return; }
    }
  }

  private cancel(rec: Rec, err: KataGoError): void {
    if (rec.state === 'done') return;
    if (rec.state === 'inflight') {
      this.proc?.write(JSON.stringify({ id: `t${++this.seq}`, action: 'terminate', terminateId: rec.id }));
    }
    this.stats.cancelled++;
    this.finish(rec, err);
    this.pump();
  }

  private finish(rec: Rec, err?: unknown, value?: Evaluation[]): void {
    if (rec.state === 'done') return;
    rec.state = 'done';
    this.all.delete(rec);
    this.inflight.delete(rec.id);
    const i = this.pending.indexOf(rec);
    if (i >= 0) this.pending.splice(i, 1);
    clearTimeout(rec.delayTimer); clearTimeout(rec.timeoutTimer);
    for (const c of rec.cleanups) c();
    if (err !== undefined) rec.reject(err); else { this.stats.completed++; rec.resolve(value!); }
  }

  /* ───────────── 响应路由 ───────────── */
  private onLine(proc: KataGoProcess, line: string): void {
    if (proc !== this.proc) return;
    const msg = parseLine(line);
    switch (msg.kind) {
      case 'analysis': {
        const rec = this.inflight.get(msg.id);
        if (!rec) return; // 已取消/已完成的迟到响应
        let ev: Evaluation;
        try {
          ev = normalizeAnalysis(msg.raw, rec.spec, this.config.reportAs, rec.topN, {
            engineVersion: this.engineVersion || undefined,
            modelId: this.config.modelPath ? this.config.modelPath.split(/[\\/]/).pop() : undefined,
          });
          ev = validateEvaluation(ev, { boardSize: rec.spec.size });
        } catch (e) {
          this.cancelOnEngine(rec);
          this.finish(rec, e instanceof EvaluationValidationError
            ? new KataGoError('PROTOCOL', `invalid evaluation: ${e.message}`)
            : e);
          this.pump(); return;
        }
        if (!ev.isFinal) { try { rec.onPartial?.(ev); } catch (e) { this.log('warn', `onPartial threw: ${String(e)}`); } return; }
        rec.results.set(ev.turn, ev);
        try { rec.onTurn?.(ev.turn, ev, rec.results.size, rec.expected); } catch (e) { this.log('warn', `onTurn threw: ${String(e)}`); }
        if (rec.results.size >= rec.expected) {
          const out = rec.turns.map((t) => rec.results.get(t));
          if (out.some((x) => !x)) this.finish(rec, new KataGoError('PROTOCOL', 'engine answered for unexpected turns'));
          else this.finish(rec, undefined, out as Evaluation[]);
          this.pump();
        }
        return;
      }
      case 'error': {
        const rec = msg.id ? this.inflight.get(msg.id) : undefined;
        if (rec) { this.finish(rec, new KataGoError('QUERY_ERROR', msg.message, { field: msg.field })); this.pump(); }
        else this.log('warn', `engine error: ${msg.message}`);
        return;
      }
      case 'warning': this.log('warn', `engine warning: ${msg.message}`); return;
      case 'action': {
        if (msg.id === 'ready-probe') {
          const version = msg.payload.version;
          if (typeof version === 'string' && version !== '') this.engineVersion = version;
          proc.emit('probe'); return;
        }
        const w = this.waiters.get(msg.id);
        if (w) { clearTimeout(w.timer); this.waiters.delete(msg.id); w.resolve(msg.payload); }
        return;
      }
      default: this.log('warn', `unparseable engine line: ${msg.line.slice(0, 200)}`);
    }
  }

  private cancelOnEngine(rec: Rec): void {
    this.proc?.write(JSON.stringify({ id: `t${++this.seq}`, action: 'terminate', terminateId: rec.id }));
  }
}
