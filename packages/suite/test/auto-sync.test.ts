import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '@gosoul/core';
import { createMemoryTransport } from '@gosoul/dsh-adapter';
import { createGoCoachTools } from '@gosoul/coach';
import { createGoRpcHost, GoRpcClient } from '../src/index';
import { mkEngine } from '../../engine/test/helpers';

const SGF = '(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[pd];W[dd])';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('auto host: setAutoAnalyze emits authoritative engineStatus to multiple clients', async () => {
  const game = Game.fromSgf(SGF);
  const engine = mkEngine();
  await engine.start();
  const host = createGoRpcHost({ game, engine, coach: createGoCoachTools({ game, engine }), autoAnalyze: true });
  const c1 = new GoRpcClient(createMemoryTransport(host));
  const c2 = new GoRpcClient(createMemoryTransport(host));
  try {
    const seen1: Array<{ autoAnalyze?: boolean; autoVersion?: number }> = [];
    const seen2: Array<{ autoAnalyze?: boolean; autoVersion?: number }> = [];
    c1.subscribe((ev) => { if (ev.type === 'engineStatus') seen1.push(ev.payload as { autoAnalyze?: boolean; autoVersion?: number }); });
    c2.subscribe((ev) => { if (ev.type === 'engineStatus') seen2.push(ev.payload as { autoAnalyze?: boolean; autoVersion?: number }); });
    const result = await c1.call<{ enabled: boolean; autoVersion: number }>('setAutoAnalyze', { enabled: false });
    assert.equal(result.enabled, false);
    await sleep(50);
    assert.ok(seen1.some((x) => x.autoAnalyze === false && x.autoVersion === result.autoVersion), 'client 1 receives authoritative state');
    assert.ok(seen2.some((x) => x.autoAnalyze === false && x.autoVersion === result.autoVersion), 'client 2 receives authoritative state');
  } finally { c1.close(); c2.close(); host.close(); await engine.stop(); }
});
