/**
 * R7-G2.5 cancelAll dispatch and cancellation semantics.
 * Red on recovery/R6.4 (unknown RPC type); green after host dispatch.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '@gosoul/core';
import { createMemoryTransport } from '@gosoul/dsh-adapter';
import { createGoCoachTools } from '@gosoul/coach';
import { createGoRpcHost, GoRpcClient } from '../src/index';
import type { RpcLiveController } from '../src/index';
import { mkEngine } from '../../engine/test/helpers';

const SGF = '(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[pd];W[dd];B[pq];W[dp])';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup(live?: RpcLiveController) {
  const game = Game.fromSgf(SGF);
  const engine = mkEngine();
  await engine.start();
  const host = createGoRpcHost({
    game, engine, coach: createGoCoachTools({ game, engine }), autoAnalyze: false, live,
  });
  const client = new GoRpcClient(createMemoryTransport(host));
  return { game, engine, host, client };
}

async function waitInFlight(client: GoRpcClient, expected: number): Promise<void> {
  for (let i = 0; i < 400; i++) {
    const st = await client.call<{ queue: { inFlight: number } }>('engineStatus');
    if (st.queue.inFlight >= expected) return;
    await sleep(10);
  }
  throw new Error('analysis did not enter in-flight queue');
}

function isCancelled(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'CANCELLED';
}

test('cancelAll: single in-flight task is aborted and reported once', async () => {
  const { engine, host, client } = await setup();
  try {
    const p = client.call('analyze', { maxVisits: 100000 });
    await waitInFlight(client, 1);
    const result = await client.call<{ cancelled: boolean; count: number }>('cancelAll');
    assert.deepEqual(result, { cancelled: true, count: 1 });
    await assert.rejects(p, isCancelled);
    const repeat = await client.call<{ cancelled: boolean; count: number }>('cancelAll');
    assert.deepEqual(repeat, { cancelled: false, count: 0 });
  } finally { client.close(); host.close(); await engine.stop(); }
});

test('cancelAll: multiple in-flight tasks are all aborted', async () => {
  const { engine, host, client } = await setup();
  try {
    const p1 = client.call('analyze', { maxVisits: 100000 });
    const p2 = client.call('analyze', { maxVisits: 100000 });
    await waitInFlight(client, 2);
    const result = await client.call<{ cancelled: boolean; count: number }>('cancelAll');
    assert.deepEqual(result, { cancelled: true, count: 2 });
    await assert.rejects(p1, isCancelled);
    await assert.rejects(p2, isCancelled);
  } finally { client.close(); host.close(); await engine.stop(); }
});

test('cancelAll: no task reports no cancellation; completed task is not counted', async () => {
  const { engine, host, client } = await setup();
  try {
    assert.deepEqual(await client.call('cancelAll'), { cancelled: false, count: 0 });
    const done = await client.call<{ evaluation: { visits: number } }>('analyze', { maxVisits: 5 });
    assert.ok(done.evaluation.visits > 0);
    assert.deepEqual(await client.call('cancelAll'), { cancelled: false, count: 0 });
  } finally { client.close(); host.close(); await engine.stop(); }
});

test('cancelAll: analysis can be started again after cancellation', async () => {
  const { engine, host, client } = await setup();
  try {
    const p = client.call('analyze', { maxVisits: 100000 });
    await waitInFlight(client, 1);
    await client.call('cancelAll');
    await assert.rejects(p, isCancelled);
    const again = await client.call<{ evaluation: { visits: number } }>('analyze', { maxVisits: 5 });
    assert.ok(again.evaluation.visits > 0);
  } finally { client.close(); host.close(); await engine.stop(); }
});

test('cancelAll: active live analysis is cancelled and reported without analyze controllers', async () => {
  let active = true;
  let cancels = 0;
  const live: RpcLiveController = {
    requestAnalysis() {},
    cancelAnalysis() { active = false; cancels += 1; },
    hasActiveAnalysis() { return active; },
  };
  const { engine, host, client } = await setup(live);
  try {
    const result = await client.call<{ cancelled: boolean; count: number }>('cancelAll');
    assert.equal(cancels, 1);
    assert.deepEqual(result, { cancelled: true, count: 0 });
    assert.deepEqual(await client.call('cancelAll'), { cancelled: false, count: 0 });
  } finally { client.close(); host.close(); await engine.stop(); }
});

test('cancelAll: count only controllers newly aborted by this call', async () => {
  const { engine, host, client } = await setup();
  try {
    const p = host.handle({ requestId: 'cc-count-1', type: 'analyze', payload: { maxVisits: 100000 } });
    await waitInFlight(client, 1);
    const one = await host.handle({ requestId: 'cc-cancel-target', type: 'cancel', payload: { targetRequestId: 'cc-count-1' } });
    assert.equal(one.ok, true);
    if (one.ok) assert.deepEqual(one.payload, { cancelled: true });
    const all = await host.handle({ requestId: 'cc-cancel-all', type: 'cancelAll', payload: {} });
    assert.equal(all.ok, true);
    if (all.ok) assert.deepEqual(all.payload, { cancelled: false, count: 0 });
    const done = await p;
    assert.equal(done.ok, false);
    if (!done.ok) assert.equal(done.error?.code, 'CANCELLED');
  } finally { client.close(); host.close(); await engine.stop(); }
});
