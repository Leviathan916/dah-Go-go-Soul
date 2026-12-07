/**
 * 生命周期状态机与竞态（整改手册任务 5）。
 * 这里用可控的假子进程精确制造“退出延迟 / 迟到退出 / 启动中 stop / 并发 restart”。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';

import { KataGoEngine, KataGoError } from '../src/index';

class FakeChild extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  closeDelayMs = 0;
  answerProbes = true;
  killed = false;
  private closed = false;

  constructor(readonly pid: number) {
    super();
    this.stdin.on('data', (chunk: Buffer) => this.onInput(chunk.toString('utf8')));
    // 与真 KataGo 一样：stdin EOF 后自行退出（可配置延迟，用来测试迟到的 exit）
    this.stdin.on('end', () => { if (!this.closed && !this.killed) setTimeout(() => this.finish(0), this.closeDelayMs); });
  }

  private onInput(text: string): void {
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      let message: Record<string, unknown>;
      try { message = JSON.parse(line) as Record<string, unknown>; } catch { continue; }
      if (message.action === 'query_version' && this.answerProbes) this.write({ id: message.id, action: 'query_version', version: 'fake-1', git_hash: 'fake' });
    }
  }

  write(payload: Record<string, unknown>): void { this.stdout.write(`${JSON.stringify(payload)}\n`); }
  ready(): void { this.stderr.write('Started, ready to begin handling requests\n'); }

  kill(): void {
    if (this.killed) return;
    this.killed = true;
    setTimeout(() => this.finish(0), this.closeDelayMs);
  }

  finish(code: number | null = 0): void {
    if (this.closed) return;
    this.closed = true;
    this.emit('close', code, null);
  }
}

function engineWith(children: FakeChild[], overrides: Record<string, unknown> = {}): { engine: KataGoEngine; spawned: FakeChild[] } {
  const spawned: FakeChild[] = [];
  const queue = [...children];
  const engine = new KataGoEngine({
    executable: 'fake-katago', modelPath: '/tmp/model.bin.gz', configPath: '/tmp/analysis.cfg',
    healthCheckIntervalMs: 0, startupTimeoutMs: 2_000, gracefulStopMs: 50, restartBackoffMs: 50,
    ...overrides,
  }, (() => {
    const child = queue.shift();
    if (!child) throw new Error('unexpected extra spawn');
    spawned.push(child);
    return child as unknown as ChildProcessWithoutNullStreams;
  }) as never);
  return { engine, spawned };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

test('lifecycle: stop waits for a delayed exit and ends in stopped', async () => {
  const child = new FakeChild(101);
  child.closeDelayMs = 80;
  const { engine } = engineWith([child]);

  const starting = engine.start();
  child.ready();
  await starting;
  assert.equal(engine.state, 'ready');

  const startedAt = Date.now();
  await engine.stop();
  const elapsed = Date.now() - startedAt;
  assert.ok(elapsed >= 60, `stop should await the delayed exit (took ${elapsed}ms)`);
  assert.equal(engine.state, 'stopped');
  assert.equal(child.killed, true);
});

test('lifecycle: a late exit from an abandoned startup does not disturb the new process', async () => {
  const first = new FakeChild(201);
  first.closeDelayMs = 120; // 启动超时被 kill 后，close 事件晚到
  first.answerProbes = false; // 让启动只能靠超时失败
  const second = new FakeChild(202);
  const { engine, spawned } = engineWith([first, second], { startupTimeoutMs: 50 });

  await assert.rejects(engine.start(), (error: unknown) => error instanceof KataGoError && error.code === 'START_FAILED');
  assert.equal(engine.state, 'failed');

  const secondStart = engine.start();
  second.ready();
  await secondStart;
  assert.equal(engine.state, 'ready');
  assert.equal(engine.pid, 202);

  await sleep(180); // first 的迟到 close
  assert.equal(engine.state, 'ready', 'stale exit must not move the new process out of ready');
  assert.equal(engine.pid, 202);
  assert.equal(spawned.length, 2);
  await engine.stop();
});

test('lifecycle: manual restart cancels a pending automatic restart (single new process)', async () => {
  const first = new FakeChild(301);
  const second = new FakeChild(302);
  const { engine, spawned } = engineWith([first, second], { restartBackoffMs: 300 });

  const starting = engine.start();
  first.ready();
  await starting;

  first.finish(1); // 模拟崩溃：onExit → restarting（等待 300ms 后自动拉起）
  assert.equal(engine.state, 'restarting');

  const manual = engine.restart(); // 手动重启应取消挂起的自动重启
  second.ready();
  await manual;
  assert.equal(engine.state, 'ready');
  assert.equal(engine.pid, 302);

  await sleep(420); // 原自动重启的时间窗
  assert.equal(engine.state, 'ready');
  assert.equal(engine.pid, 302, 'the cancelled auto-restart must not spawn a third process');
  assert.equal(spawned.length, 2);
  await engine.stop();
});

test('lifecycle: two concurrent restarts share one stop/start (single new process)', async () => {
  const first = new FakeChild(401);
  const second = new FakeChild(402);
  const { engine, spawned } = engineWith([first, second]);

  const starting = engine.start();
  first.ready();
  await starting;

  const p1 = engine.restart();
  const p2 = engine.restart();
  second.ready();
  await Promise.all([p1, p2]);

  assert.equal(engine.state, 'ready');
  assert.equal(engine.pid, 402);
  assert.equal(spawned.length, 2, 'concurrent restarts must not spawn extra processes');
  await engine.stop();
});

test('lifecycle: crash → restarting → starting → ready with a traceable state sequence', async () => {
  const first = new FakeChild(501);
  const second = new FakeChild(502);
  const { engine } = engineWith([first, second], { restartBackoffMs: 20 });
  const states: string[] = [];
  engine.on('state', (state) => states.push(state));

  const starting = engine.start();
  first.ready();
  await starting;
  first.finish(9); // 崩溃

  second.ready();
  await new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      if (engine.state === 'ready' && states.length >= 4) { clearInterval(timer); resolve(); }
    }, 5);
    setTimeout(() => { clearInterval(timer); resolve(); }, 2_000);
  });

  assert.deepEqual(states, ['starting', 'ready', 'restarting', 'starting', 'ready']);
  await engine.stop();
});
