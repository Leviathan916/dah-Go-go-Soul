import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskStore, type RunContext } from '../src/task-store';

const defer = <T>() => { let resolve!: (v: T) => void, reject!: (e: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

test('single-flight: same key while running reuses the request; finished success is reused without re-running', async () => {
  const store = new TaskStore<string>();
  let calls = 0;
  const d = defer<string>();
  const run = () => { calls++; return d.promise; };
  const p1 = store.start('k', run);
  const p2 = store.start('k', run);
  assert.equal(p1, p2);
  assert.equal(calls, 1);
  d.resolve('R');
  const s = await p1;
  assert.equal(s.status, 'success');
  assert.equal(s.result, 'R');
  const again = await store.start('k', run); // “切回来”：不重新发起
  assert.equal(again.result, 'R');
  assert.equal(calls, 1);
});

test('tab switch simulation: unmount/remount only subscribes again, progress and result survive', async () => {
  const store = new TaskStore<string>();
  const d = defer<string>();
  let reportRef!: RunContext['report'];
  void store.start('report', ({ report }) => { reportRef = report; return d.promise; });
  let seen = 0;
  const off = store.subscribe(() => seen++); // 面板 A 挂载
  reportRef({ phase: 'scan', done: 3, total: 10 });
  off();                                      // 切走：卸载
  reportRef({ phase: 'scan', done: 7, total: 10 }); // 任务继续、不通知已卸载的监听器
  const seenBefore = seen;
  assert.equal(seenBefore, 1);
  const off2 = store.subscribe(() => seen++); // 切回来：重新订阅
  assert.deepEqual(store.getState('report').progress, { phase: 'scan', done: 7, total: 10 });
  d.resolve('DONE');
  await new Promise((r) => setImmediate(r));
  assert.equal(store.getState('report').status, 'success');
  assert.equal(store.getState('report').result, 'DONE');
  off2();
});

test('getState keeps the same reference until something changes (safe for useSyncExternalStore)', async () => {
  const store = new TaskStore<number>();
  assert.equal(store.getState('x'), store.getState('y'), 'idle is a shared constant');
  const d = defer<number>();
  void store.start('x', () => d.promise);
  const a = store.getState('x');
  assert.equal(store.getState('x'), a);
  d.resolve(1); await new Promise((r) => setImmediate(r));
  assert.notEqual(store.getState('x'), a);
});

test('cancel: aborts the signal, state becomes cancelled, last good result is kept, late completion is ignored', async () => {
  const store = new TaskStore<string>();
  await store.start('k', async () => 'FIRST');
  const d = defer<string>();
  let aborted = false;
  const p = store.start('k', ({ signal }) => { signal.addEventListener('abort', () => { aborted = true; }); return d.promise; }, { force: true });
  assert.equal(store.getState('k').result, 'FIRST', 'previous result remains visible while re-running');
  assert.equal(store.cancel('k'), true);
  assert.equal(aborted, true);
  assert.equal(store.getState('k').status, 'cancelled');
  d.resolve('LATE');
  await p;
  assert.equal(store.getState('k').status, 'cancelled');
  assert.equal(store.getState('k').result, 'FIRST', 'late result must not overwrite');
  assert.equal(store.cancel('k'), false);
});

test('failure keeps the previous successful result; error is exposed', async () => {
  const store = new TaskStore<string>();
  await store.start('k', async () => 'GOOD');
  const s = await store.start('k', async () => { throw Object.assign(new Error('engine down'), { code: 'ENGINE_CRASHED' }); }, { force: true });
  assert.equal(s.status, 'error');
  assert.deepEqual(s.error, { code: 'ENGINE_CRASHED', message: 'engine down' });
  assert.equal(s.result, 'GOOD');
  const retry = await store.start('k', async () => 'AGAIN'); // 错误状态下再次 start 会重跑
  assert.equal(retry.result, 'AGAIN');
});

test('synchronous throw inside the runner becomes an error state (start never rejects)', async () => {
  const store = new TaskStore<string>();
  const s = await store.start('k', (() => { throw new Error('sync'); }) as never);
  assert.equal(s.status, 'error');
  assert.equal(s.error?.message, 'sync');
});

test('force while running supersedes the old task; the old one’s late result is ignored', async () => {
  const store = new TaskStore<string>();
  const d1 = defer<string>(), d2 = defer<string>();
  let firstAborted = false;
  const p1 = store.start('k', ({ signal }) => { signal.addEventListener('abort', () => { firstAborted = true; }); return d1.promise; });
  const p2 = store.start('k', () => d2.promise, { force: true });
  assert.notEqual(p1, p2);
  assert.equal(firstAborted, true);
  d1.resolve('OLD'); await new Promise((r) => setImmediate(r));
  assert.equal(store.getState('k').status, 'running');
  d2.resolve('NEW'); await p2;
  assert.equal(store.getState('k').result, 'NEW');
});

test('progress reports from a cancelled/old run are dropped', async () => {
  const store = new TaskStore<string>();
  let oldReport!: RunContext['report'];
  void store.start('k', ({ report }) => { oldReport = report; return new Promise(() => {}); });
  store.cancel('k');
  oldReport({ phase: 'scan', done: 9, total: 10 });
  assert.equal(store.getState('k').progress, null);
});

test('dropWhere (e.g. game epoch changed) cancels running tasks and removes entries', async () => {
  const store = new TaskStore<string>();
  let aborted = false;
  void store.start('1:report', ({ signal }) => { signal.addEventListener('abort', () => { aborted = true; }); return new Promise(() => {}); });
  await store.start('2:report', async () => 'keep');
  const n = store.dropWhere((k) => k.startsWith('1:'));
  assert.equal(n, 1);
  assert.equal(aborted, true);
  assert.equal(store.getState('1:report').status, 'idle');
  assert.equal(store.getState('2:report').result, 'keep');
});

test('LRU eviction never evicts a running task', async () => {
  const store = new TaskStore<string>({ maxEntries: 2 });
  void store.start('run', () => new Promise(() => {}));
  await store.start('a', async () => 'a');
  await store.start('b', async () => 'b');
  await store.start('c', async () => 'c');
  assert.equal(store.getState('run').status, 'running');
  assert.equal(store.getState('a').status, 'idle', 'oldest finished entry evicted');
  assert.equal(store.getState('c').result, 'c');
});
