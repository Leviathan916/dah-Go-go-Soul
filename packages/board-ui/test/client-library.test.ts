/**
 * 棋谱库开新局回归（交接问题 1）：
 * 事件通道静默（GET 轮询永远返回空 events）时，打开棋局 B 必须立即采纳
 * libraryOpen 响应里的权威快照，手数/棋盘切换到 B，而不是停留在 A。
 * 用 jsdom + 真 react-dom + 假 fetch 挂载 plugin-ui 的 Workbench。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { Game } from '@gosoul/core';

const sgfA = '(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[pd];W[dd];B[pq])'; // 3 手
const sgfB = '(;GM[1]SZ[19]KM[6.5]RU[Japanese];B[pp];W[dd];B[dp];W[cc];B[qc])'; // 5 手

const engine = {
  state: 'ready', pid: 777, queue: { pending: 0, inFlight: 0, delayed: 0 },
  model: 'g170.bin.gz', version: '1.18.2', recentLogs: [{ ts: 1, level: 'info', text: 'ready' }],
  autoAnalyze: true, live: { maxVisits: 200, topN: 8, includeOwnership: true, partialEverySec: 0.5, debounceMs: 120 },
};

function installDom(): JSDOM {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="app"></div></body></html>', { pretendToBeVisual: true });
  const g = globalThis as unknown as Record<string, unknown>;
  const set = (key: string, value: unknown): void => {
    try { Object.defineProperty(g, key, { value, writable: true, configurable: true }); } catch { /* 只读全局保持原样 */ }
  };
  set('window', dom.window);
  set('document', dom.window.document);
  set('HTMLElement', dom.window.HTMLElement);
  set('SVGElement', dom.window.SVGElement);
  set('Element', dom.window.Element);
  set('Node', dom.window.Node);
  set('Event', dom.window.Event);
  set('MouseEvent', dom.window.MouseEvent);
  set('KeyboardEvent', dom.window.KeyboardEvent);
  set('getComputedStyle', dom.window.getComputedStyle.bind(dom.window));
  set('IS_REACT_ACT_ENVIRONMENT', true);
  return dom;
}

function installFetch(gameA: Game, gameB: Game): void {
  (globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: { method?: string; body?: string }) => {
    if (!init || init.method === 'GET') {
      // 事件通道静默：snapshot 事件永远不会送达，UI 只能靠权威响应。
      return new Response(JSON.stringify({ events: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (String(url).endsWith('/diag')) return new Response(null, { status: 204 });
    const request = JSON.parse(init.body ?? '{}') as { requestId: string; type: string };
    let payload: unknown = {};
    if (request.type === 'sync') {
      payload = {
        snapshot: gameA.getSnapshot(), analysisRevision: 0,
        stamp: { bootId: 'host-b', docEpoch: 0, rev: 1 }, sourceInfo: gameA.sourceInfo, engine,
      };
    } else if (request.type === 'engineStatus') {
      payload = engine;
    } else if (request.type === 'libraryList') {
      payload = {
        entries: [
          { id: 'a', name: '局A', source: 'review', createdAt: '2026-12-08T10:00:00Z', moveCount: 3, black: '黑A', white: '白A' },
          { id: 'b', name: '局B', source: 'review', createdAt: '2026-12-09T10:00:00Z', moveCount: 5, black: '黑B', white: '白B' },
        ],
      };
    } else if (request.type === 'libraryOpen') {
      payload = {
        snapshot: gameB.getSnapshot(), analysisRevision: 0,
        stamp: { bootId: 'host-b', docEpoch: 1, rev: 1 },
        entry: { black: '黑B', white: '白B' }, sgfHash: 'hash-b',
      };
    }
    return new Response(JSON.stringify({ requestId: request.requestId, ok: true, payload }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('client library: 事件静默时打开新局 B，必须立即采纳响应快照而不是停留在 A', async () => {
  const dom = installDom();
  const app = dom.window.document.getElementById('app') as HTMLElement;
  const gameA = Game.fromSgf(sgfA);
  const gameB = Game.fromSgf(sgfB);
  installFetch(gameA, gameB);

  let captured: { id: string; factory: (require: (id: string) => unknown) => unknown } | null = null;
  (dom.window as unknown as Record<string, unknown>).__ModuleLoader__ = {
    load(mod: { id: string; factory: (require: (id: string) => unknown) => unknown }) { captured = mod; },
  };

  const React = await import('react');
  await import('../../../plugin-ui/src/client');
  const mod = captured as { id: string; factory: (require: (id: string) => unknown) => unknown } | null;
  assert.ok(mod, 'plugin-ui 客户端已通过 __ModuleLoader__ 注册');

  const plugin = mod.factory((id: string) => {
    if (id === 'react') return React;
    throw new Error(`意外的模块请求: ${id}`);
  }) as { apply(ctx: unknown): void };

  let mainRender: (() => unknown) | null = null;
  const ctx = {
    slots: {
      inject: (_name: string, fn: () => unknown) => { fn(); },
      register: (spec: { name: string }, render: () => unknown) => {
        if (spec.name === 'main') mainRender = render;
        return () => {};
      },
    },
    layout: { selectPanel: () => {} },
  };
  plugin.apply(ctx);
  assert.ok(mainRender, 'main 槽位已注册 Workbench');

  const root = createRoot(app);
  try {
    await act(async () => { root.render(mainRender!() as never); await sleep(150); });
    assert.match(app.textContent ?? '', /0\/3 手/, '初始显示棋局 A（3 手）');

    const navBtn = [...app.querySelectorAll('button')].find((b) => b.textContent === '棋谱库') as HTMLButtonElement;
    assert.ok(navBtn, '棋谱库导航按钮存在');
    await act(async () => { navBtn.click(); await sleep(120); });

    const openB = [...app.querySelectorAll('button')]
      .filter((b) => b.textContent === '打开')
      .find((b) => b.parentElement?.textContent?.includes('局B')) as HTMLButtonElement;
    assert.ok(openB, '棋局 B 的打开按钮存在');
    await act(async () => { openB.click(); await sleep(200); });

    const text = app.textContent ?? '';
    assert.match(text, /0\/5 手/, '打开 B 后必须立即显示 B 的手数（权威响应快照）');
    assert.doesNotMatch(text, /0\/3 手/, '不得停留在棋局 A');
  } finally {
    await act(async () => { root.unmount(); });
    dom.window.close();
  }
});
