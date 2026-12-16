/**
 * 传输层轮询回归（延迟优化 5c）：服务端 GET 本就是长轮询（waitForEvent 挂起等事件），
 * 客户端在「返回了事件」或「响应被服务端挂起足够久」后应立即续询，
 * 不再空等 pollMs；只有「空响应且返回很快」时才等 pollMs，避免对非长轮询服务忙轮询。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { createHttpTransport } from '../src/index';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const event = (seq: number) => ({ seq, type: 'snapshot', payload: {}, analysisRevision: 0 });
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

test('transport: 服务端挂起后返回事件，应立即续询而不是再等 pollMs', async () => {
  const requestTimes: number[] = [];
  let first = true;
  const fetchImpl = (async () => {
    requestTimes.push(Date.now());
    if (first) {
      first = false;
      await sleep(120); // 模拟服务端长轮询挂起
      return json({ events: [event(1)] });
    }
    return json({ events: [] });
  }) as unknown as typeof fetch;

  const transport = createHttpTransport({ endpoint: '/rpc', pollMs: 100, fetchImpl });
  transport.subscribe(() => {});
  await sleep(260);
  transport.close?.();

  assert.ok(requestTimes.length >= 2, '应已发出续询');
  const gap = requestTimes[1]! - requestTimes[0]!;
  assert.ok(gap < 160, `长轮询返回后应立即续询，实际间隔 ${gap}ms（含 120ms 服务端挂起）`);
});

test('transport: 响应带回事件时立即续询，排空服务端积压', async () => {
  const requestTimes: number[] = [];
  let first = true;
  const fetchImpl = (async () => {
    requestTimes.push(Date.now());
    if (first) { first = false; return json({ events: [event(1)] }); }
    return json({ events: [] });
  }) as unknown as typeof fetch;

  const transport = createHttpTransport({ endpoint: '/rpc', pollMs: 100, fetchImpl });
  transport.subscribe(() => {});
  await sleep(160);
  transport.close?.();

  assert.ok(requestTimes.length >= 2, '应已发出续询');
  const gap = requestTimes[1]! - requestTimes[0]!;
  assert.ok(gap < 50, `带回事件的响应后应立即续询，实际间隔 ${gap}ms`);
});

test('transport: 空响应且返回很快时仍等 pollMs，避免忙轮询', async () => {
  const requestTimes: number[] = [];
  const fetchImpl = (async () => {
    requestTimes.push(Date.now());
    return json({ events: [] });
  }) as unknown as typeof fetch;

  const transport = createHttpTransport({ endpoint: '/rpc', pollMs: 100, fetchImpl });
  transport.subscribe(() => {});
  await sleep(160);
  transport.close?.();

  assert.ok(requestTimes.length >= 2, '应已发出续询');
  const gap = requestTimes[1]! - requestTimes[0]!;
  assert.ok(gap >= 80, `空快响应应保持 pollMs 节奏，实际间隔 ${gap}ms`);
});
