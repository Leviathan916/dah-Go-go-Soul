import { spawn as nodeSpawn, type ChildProcessWithoutNullStreams, type SpawnOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { StringDecoder } from 'node:string_decoder';

/** 把任意切分的数据块还原成按行输出；多字节字符跨块也安全 */
export class LineSplitter {
  private buf = '';
  private dec = new StringDecoder('utf8');
  push(chunk: Buffer | string): string[] {
    this.buf += typeof chunk === 'string' ? chunk : this.dec.write(chunk);
    const parts = this.buf.split('\n');
    this.buf = parts.pop() ?? '';
    return parts.map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l)).filter((l) => l.length > 0);
  }
  flush(): string[] {
    const rest = (this.buf + this.dec.end()).trim();
    this.buf = '';
    return rest ? [rest] : [];
  }
}

export interface ProcessOptions {
  executable: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string>;
}
export type SpawnFn = (cmd: string, args: string[], opts: SpawnOptions) => ChildProcessWithoutNullStreams;

/** 当前存活的 KataGo 子进程；信号兜底时统一杀掉，避免孤儿。 */
const liveChildren = new Set<ChildProcessWithoutNullStreams>();
let signalGuardInstalled = false;

/**
 * 宿主没有接管 SIGINT/SIGTERM 时，装一个最小兜底：
 * 杀光 liveChildren，再按 130/143 退出。宿主已有 handler 时不动它。
 * 注意：这只覆盖 Node 进程收到信号的情况；Windows 强杀仍依赖 stdin EOF。
 */
function ensureSignalGuard(): void {
  if (signalGuardInstalled) return;
  signalGuardInstalled = true;
  const signals: NodeJS.Signals[] = process.platform === 'win32'
    ? ['SIGINT', 'SIGTERM', 'SIGBREAK']
    : ['SIGINT', 'SIGTERM'];
  for (const signal of signals) {
    if (process.listenerCount(signal) > 0) continue; // 宿主已接管，避免抢信号
    process.once(signal, () => {
      for (const child of liveChildren) {
        try { child.kill('SIGKILL'); } catch { /* 已退出 */ }
      }
      process.exit(signal === 'SIGINT' ? 130 : 143);
    });
  }
}
export interface ExitInfo { code: number | null; signal: NodeJS.Signals | null }

/**
 * 单个 katago 子进程的薄封装。事件：
 *  line(stdout 行) / stderr(行) / ready / exit(ExitInfo) / error(Error)
 * 防孤儿：① 父进程 'exit' 时同步 SIGKILL；② KataGo 在 stdin EOF 时自行退出，
 * 因此父进程被强杀、管道关闭后子进程也会退出；③ stop() 依次 EOF → SIGTERM → SIGKILL。
 */
export class KataGoProcess extends EventEmitter {
  private child: ChildProcessWithoutNullStreams | null = null;
  private exited = false;
  private tail: string[] = [];
  private exitHook: (() => void) | null = null;

  constructor(private readonly opts: ProcessOptions, private readonly spawnFn: SpawnFn = nodeSpawn as SpawnFn) { super(); }

  get pid(): number | undefined { return this.child?.pid; }
  get hasExited(): boolean { return this.exited; }
  stderrTail(n = 30): string[] { return this.tail.slice(-n); }

  start(): void {
    const child = this.spawnFn(this.opts.executable, this.opts.args, {
      cwd: this.opts.cwd,
      env: { ...process.env, ...this.opts.env },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.child = child;
    ensureSignalGuard();
    liveChildren.add(child);
    const forgetChild = () => { liveChildren.delete(child); };
    child.once('close', forgetChild);
    this.exitHook = () => { try { child.kill('SIGKILL'); } catch { /* 已退出 */ } };
    process.once('exit', this.exitHook);

    const out = new LineSplitter(), err = new LineSplitter();
    child.stdout.on('data', (d: Buffer) => { for (const l of out.push(d)) this.emit('line', l); });
    child.stderr.on('data', (d: Buffer) => {
      for (const l of err.push(d)) {
        this.tail.push(l);
        if (this.tail.length > 200) this.tail.shift();
        this.emit('stderr', l);
        if (/ready to begin handling requests/i.test(l)) this.emit('ready');
      }
    });
    child.stdin.on('error', (e) => this.emit('error', e)); // EPIPE 等：交给上层记录，不抛未处理异常
    child.on('error', (e: NodeJS.ErrnoException) => {
      this.emit('error', e);
      if (e.code === 'ENOENT' || e.code === 'EACCES') this.markExited({ code: -1, signal: null });
    });
    child.on('close', (code, signal) => {
      for (const l of out.flush()) this.emit('line', l);
      for (const l of err.flush()) { this.tail.push(l); this.emit('stderr', l); }
      this.markExited({ code, signal });
    });
  }

  private markExited(info: ExitInfo): void {
    if (this.exited) return;
    if (this.child) liveChildren.delete(this.child);
    this.exited = true;
    if (this.exitHook) { process.off('exit', this.exitHook); this.exitHook = null; }
    this.emit('exit', info);
  }

  /**
   * 写入一行（自动补 \n）。
   * 返回 false 只代表“进程不可写/写入抛错”；stdin.write 返回的 false
   * 是 Node 的背压信号（数据已被接受、只是缓冲），不能当成未写入回滚重发。
   */
  write(line: string): boolean {
    const c = this.child;
    if (!c || this.exited || !c.stdin.writable) return false;
    try {
      c.stdin.write(line.endsWith('\n') ? line : line + '\n');
      return true;
    } catch { return false; }
  }

  kill(signal: NodeJS.Signals = 'SIGKILL'): void {
    try { this.child?.kill(signal); } catch { /* ignore */ }
  }

  /** 优雅退出：关闭 stdin → 等待 → SIGTERM → SIGKILL */
  async stop(graceMs: number): Promise<void> {
    const child = this.child;
    if (!child || this.exited) return;
    const gone = new Promise<true>((res) => this.once('exit', () => res(true)));
    const waitFor = (ms: number) => Promise.race([gone, new Promise<false>((r) => setTimeout(() => r(false), ms).unref())]);
    try { child.stdin.end(); } catch { /* ignore */ }
    if (await waitFor(graceMs)) return;
    this.kill('SIGTERM');
    if (await waitFor(2_000)) return;
    this.kill('SIGKILL');
    await waitFor(2_000);
  }
}
