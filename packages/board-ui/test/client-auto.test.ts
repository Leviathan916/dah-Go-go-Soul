/**
 * R7-G2.5 自动分析 UI/宿主一致性（React/jsdom + 真实 RPC 请求）。
 * 使用现有 plugin-ui Workbench 与假 fetch；不扩建 Chromium harness。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Game } from '@gosoul/core';

const sgf = '(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[pd];W[dd];B[pq])';
function installDom(): JSDOM {
  const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', { pretendToBeVisual: true });
  const g = globalThis as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries({
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    SVGElement: dom.window.SVGElement, Element: dom.window.Element, Node: dom.window.Node,
    Event: dom.window.Event, MouseEvent: dom.window.MouseEvent, KeyboardEvent: dom.window.KeyboardEvent,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window), IS_REACT_ACT_ENVIRONMENT: true,
  })) { try { Object.defineProperty(g, k, { value: v, writable: true, configurable: true }); } catch {} }
  return dom;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function mount(autoFail: boolean) {
  const dom = installDom();
  const app = dom.window.document.getElementById('app') as HTMLElement;
  const game = Game.fromSgf(sgf);
  const engine = { state: 'ready', pid: 777, queue: { pending: 0, inFlight: 0, delayed: 0 }, model: 'g170.bin.gz', version: '1.18.2', recentLogs: [], autoAnalyze: true, autoVersion: 1, live: { maxVisits: 200, topN: 8, includeOwnership: true, partialEverySec: 0.5, debounceMs: 120 } };
  const calls: Array<{ type: string; payload: unknown }> = [];
  (globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: { method?: string; body?: string }) => {
    if (!init || init.method === 'GET') return new Response(JSON.stringify({ events: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (String(url).endsWith('/diag')) return new Response(null, { status: 204 });
    const request = JSON.parse(init.body ?? '{}') as { requestId: string; type: string; payload?: unknown };
    calls.push({ type: request.type, payload: request.payload });
    let payload: unknown = {};
    if (request.type === 'sync') payload = { snapshot: game.getSnapshot(), analysisRevision: 0, stamp: { bootId: 'b', docEpoch: 0, rev: 1 }, engine };
    else if (request.type === 'engineStatus') payload = engine;
    else if (request.type === 'setAutoAnalyze') {
      const enabled = !!(request.payload as { enabled?: boolean })?.enabled;
      if (autoFail) return new Response(JSON.stringify({ requestId: request.requestId, ok: false, error: { code: 'ENGINE_ERROR', message: 'denied' } }), { status: 200, headers: { 'content-type': 'application/json' } });
      payload = { enabled, autoVersion: 2 };
    }
    return new Response(JSON.stringify({ requestId: request.requestId, ok: true, payload }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  (dom.window as unknown as Record<string, unknown>).__ModuleLoader__ = {
    load(mod: unknown) { (mount as unknown as { captured: unknown }).captured = mod; },
  };
  const React = await import('react');
  await import('../../../plugin-ui/src/client');
  const mod = (mount as unknown as { captured?: { factory: (require: (id: string) => unknown) => unknown } }).captured!;
  const plugin = mod.factory((id: string) => { if (id === 'react') return React; throw new Error('unexpected ' + id); }) as { apply(ctx: unknown): void };
  let mainRender: (() => unknown) | null = null;
  plugin.apply({ slots: { inject: (_n: string, fn: () => unknown) => fn(), register: (spec: { name: string }, render: () => unknown) => { if (spec.name === 'main') mainRender = render; return () => {}; } }, layout: { selectPanel: () => {} } });
  const root = createRoot(app);
  await act(async () => { root.render(mainRender!() as never); await sleep(200); });
  return { dom, app, root, calls, engine };
}

test('auto UI: checkbox calls setAutoAnalyze and adopts authoritative host state', async () => {
  const f = await mount(false);
  try {
    const label = [...f.app.querySelectorAll('label')].find((l) => (l.textContent ?? '').includes('自动分析'));
    assert.ok(label, '自动分析 label');
    const input = label!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    assert.ok(input, '自动分析 checkbox');
    assert.equal(input.checked, true);
    await act(async () => { input.click(); await sleep(200); });
    assert.ok(f.calls.some((c) => c.type === 'setAutoAnalyze' && (c.payload as { enabled?: boolean })?.enabled === false), 'UI must call setAutoAnalyze(false)');
    assert.equal(input.checked, false, 'UI must adopt false after host success');
  } finally { await act(async () => { f.root.unmount(); }); f.dom.window.close(); }
});

test('auto UI: host RPC failure leaves authoritative checked state intact', async () => {
  const f = await mount(true);
  try {
    const label = [...f.app.querySelectorAll('label')].find((l) => (l.textContent ?? '').includes('自动分析'));
    const input = label!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    assert.equal(input.checked, true);
    await act(async () => { input.click(); await sleep(200); });
    assert.ok(f.calls.some((c) => c.type === 'setAutoAnalyze'), 'setAutoAnalyze attempted');
    assert.equal(input.checked, true, 'failed RPC must not falsely show off');
  } finally { await act(async () => { f.root.unmount(); }); f.dom.window.close(); }
});
