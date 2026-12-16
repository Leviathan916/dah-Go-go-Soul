/**
 * Deterministic companion to transport-poll.test.ts (which retains its real
 * Response construction, timers and wall-clock thresholds). This file checks
 * requested delays and protocol state, NOT elapsed-time performance.
 * node:test isolates files; tests here are sequential and mocks are scoped
 * to each TestContext. No production clock/scheduler injection is needed.
 */
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHttpTransport, type HttpTransportOptions } from '../src/rpc';

const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const event = (seq: number, bootId?: string) => ({ seq, bootId, type: 'snapshot', payload: {}, analysisRevision: 0 });
// Minimal fetch response contract: intentionally avoids constructing Response.
const json = (body: unknown, status = 200) => ({
  ok: status >= 200 && status < 300, status, json: async () => body,
}) as Response;
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

type Step = () => Response | Promise<Response>;
function harness(t: TestContext, options: Partial<HttpTransportOptions> = {}) {
  let now = 10_000;
  const pending = new Map<object, { run: () => void; delay: number }>();
  const calls: { url: string; method: string; body?: string }[] = [];
  const delays: number[] = [];
  const steps: Step[] = [];
  const seen: number[] = [];
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', ((fn: (...args: unknown[]) => void, delay = 0, ...args: unknown[]) => {
    const handle = {};
    delays.push(delay);
    pending.set(handle, { run: () => fn(...args), delay });
    return handle;
  }) as unknown as typeof setTimeout);
  t.mock.method(globalThis, 'clearTimeout', ((handle: object) => { pending.delete(handle); }) as unknown as typeof clearTimeout);
  const transport = createHttpTransport({ endpoint: '/rpc', pollMs: 100, ...options,
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body as string | undefined });
      const step = steps.shift();
      // Detect missing/extra fetches in assertions outside the transport catch.
      if (!step) throw new Error('unexpected fetch');
      return step();
    },
  });
  t.after(() => transport.close?.());
  return {
    transport, calls, delays, steps, seen,
    advance(ms: number) { now += ms; },
    async start() { transport.subscribe(e => seen.push(e.seq)); await flush(); },
    expectPending(expected: number[]) {
      assert.deepEqual([...pending.values()].map(job => job.delay), expected);
    },
    async next(expected: number) {
      assert.equal(pending.size, 1, 'exactly one pending poll');
      const [handle, job] = [...pending.entries()][0]!;
      assert.equal(job.delay, expected, 'requested continuation delay');
      pending.delete(handle);
      now += job.delay;
      job.run();
      await flush();
    },
    expectUrls(expected: string[]) { assert.deepEqual(calls.map(c => c.url), expected); },
  };
}

test('deterministic poll: quick event response drains immediately and advances cursor', async t => {
  const h = harness(t);
  h.steps.push(() => json({ events: [event(1)] }), () => json({ events: [event(2)] }), () => json({ events: [] }));
  await h.start();
  h.expectPending([0]);
  await h.next(0);
  h.expectPending([0]);
  await h.next(0);
  h.expectUrls(['/rpc?since=0', '/rpc?since=1', '/rpc?since=2']);
  assert.deepEqual(h.seen, [1, 2]);
  assert.deepEqual(h.delays, [0, 0, 100]);
  h.expectPending([100]);
});

for (const [elapsed, expected] of [[99, 100], [100, 0], [120, 0]] as const) {
  test(`deterministic poll: empty response after ${elapsed}ms requests ${expected}ms`, async t => {
    const h = harness(t);
    h.steps.push(() => { h.advance(elapsed); return json({ events: [] }); }, () => json({ events: [] }));
    await h.start();
    h.expectPending([expected]);
    await h.next(expected);
    h.expectUrls(['/rpc?since=0', '/rpc?since=0']);
    assert.deepEqual(h.seen, []);
    assert.deepEqual(h.delays, [expected, 100]);
  });
}

test('deterministic poll: held event response does not add another pollMs', async t => {
  const h = harness(t);
  const response = deferred<Response>();
  h.steps.push(() => response.promise, () => json({ events: [] }));
  await h.start();
  h.expectPending([]);
  h.transport.subscribe(() => {}); // must not start another in-flight GET
  h.expectUrls(['/rpc?since=0']);
  h.advance(120);
  response.resolve(json({ events: [event(1)] }));
  await flush();
  await h.next(0);
  h.expectUrls(['/rpc?since=0', '/rpc?since=1']);
  assert.deepEqual(h.seen, [1]);
  assert.deepEqual(h.delays, [0, 100]);
});

test('deterministic poll: quick network failure and HTTP error retry at pollMs', async t => {
  const h = harness(t);
  h.steps.push(() => { throw new Error('network failure'); }, () => json({}, 503), () => json({ events: [event(1)] }));
  await h.start();
  await h.next(100);
  await h.next(100);
  h.expectUrls(['/rpc?since=0', '/rpc?since=0', '/rpc?since=0']);
  assert.deepEqual(h.seen, [1]);
  assert.deepEqual(h.delays, [100, 100, 0]);
  h.expectPending([0]);
});

for (const pollMs of [100, 400]) {
  test(`deterministic poll: boot mismatch, failed resync and retry (pollMs=${pollMs})`, async t => {
    const synced: unknown[] = [];
    const errors: unknown[] = [];
    const initial = { seq: 7, stamp: { bootId: 'old' } };
    const recovered = { seq: 10, stamp: { bootId: 'new' } };
    const h = harness(t, { pollMs, startAfterSync: true, onResync: p => synced.push(p), onSyncError: e => errors.push(e) });
    h.steps.push(() => json({ ok: true, payload: initial }),
      () => json({ bootId: 'new', events: [event(8, 'new')] }),
      () => json({}, 503), () => json({ ok: true, payload: recovered }),
      () => json({ bootId: 'new', events: [event(11, 'new')] }));
    await h.start();
    h.expectUrls([]);
    h.expectPending([]);
    assert.equal((await h.transport.call({ requestId: 'initial', type: 'sync' })).ok, true);
    await h.next(0);
    h.expectUrls(['/rpc', '/rpc?since=7&boot=old', '/rpc']);
    assert.equal(errors.length, 1);
    assert.deepEqual(h.seen, []);
    assert.deepEqual(synced, []);
    for (const call of h.calls.filter(c => c.method === 'POST').slice(1)) {
      assert.equal(JSON.parse(call.body!).type, 'sync');
    }
    await h.next(Math.max(250, pollMs));
    assert.deepEqual(synced, [recovered]);
    assert.deepEqual(h.seen, []);
    assert.equal(JSON.parse(h.calls[3]!.body!).type, 'sync');
    await h.next(pollMs);
    h.expectUrls(['/rpc', '/rpc?since=7&boot=old', '/rpc', '/rpc', '/rpc?since=10&boot=new']);
    assert.deepEqual(h.seen, [11]);
    assert.deepEqual(h.delays, [0, Math.max(250, pollMs), pollMs, 0]);
    assert.equal(errors.length, 1);
  });
}

test('deterministic poll: close cancels scheduled continuation', async t => {
  const h = harness(t);
  h.steps.push(() => json({ events: [] }));
  await h.start();
  h.expectPending([100]);
  h.transport.close?.();
  h.expectPending([]);
  h.transport.subscribe(() => {});
  await flush();
  h.expectUrls(['/rpc?since=0']);
  assert.deepEqual(h.delays, [100]);
});

for (const stage of ['fetch', 'json'] as const) {
  test(`deterministic poll: close during ${stage} suppresses late event and continuation`, async t => {
    const h = harness(t);
    const response = deferred<Response>();
    const body = deferred<unknown>();
    h.steps.push(() => stage === 'fetch' ? response.promise : ({ ok: true, json: () => body.promise }) as Response);
    await h.start();
    h.expectPending([]);
    h.transport.close?.();
    if (stage === 'fetch') response.resolve(json({ events: [event(1)] }));
    else body.resolve({ events: [event(1)] });
    await flush();
    h.expectPending([]);
    h.expectUrls(['/rpc?since=0']);
    assert.deepEqual(h.seen, []);
    assert.deepEqual(h.delays, []);
  });
}
