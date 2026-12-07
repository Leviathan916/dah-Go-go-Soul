/**
 * 浏览器入口（plugin-bundle/client.ts）的真 React 挂载测试：
 * 侧栏入口 → Portal 面板 → 关闭 → 再开保持会话；设置面板真正挂上 Workbench。
 * 用 jsdom + 真 react-dom + 假 fetch 模拟 DSH 的 /api/go-katago/rpc。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import * as ReactDOM from 'react-dom';
import { createRoot } from 'react-dom/client';

import { Game } from '@dsh-go/go-core';
import { makePanel } from '../../../plugin-bundle/src/client';

const sgf = '(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[pd];W[dd];B[pq])';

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

function installFetch(): string[] {
  const game = Game.fromSgf(sgf);
  const calls: string[] = [];
  (globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: { method?: string; body?: string }) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    if (!init || init.method === 'GET') {
      return new Response(JSON.stringify({ events: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (String(url).endsWith('/diag')) return new Response(null, { status: 204 });
    const request = JSON.parse(init.body ?? '{}') as { requestId: string; type: string };
    let payload: unknown = {};
    if (request.type === 'sync') {
      payload = {
        snapshot: game.getSnapshot(), analysisRevision: 0, sgf: game.toSgf(), seq: 0,
        evaluations: [], sourceInfo: game.sourceInfo, engine,
      };
    } else if (request.type === 'engineStatus') {
      payload = engine;
    }
    return new Response(JSON.stringify({ requestId: request.requestId, ok: true, payload }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  };
  return calls;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('client entry: 侧栏入口打开 Portal 面板，能关闭、能再打开，会话不丢', async () => {
  const dom = installDom();
  const app = dom.window.document.getElementById('app') as HTMLElement;
  const calls = installFetch();
  const React = await import('react');
  const SidebarEntry = makePanel(React as never, ReactDOM as never);
  const root = createRoot(app);
  try {
    await act(async () => { root.render(createElement(SidebarEntry as never, { wide: true })); });
    const entry = app.querySelector('.gk-entry') as HTMLButtonElement;
    assert.ok(entry, '侧栏入口已渲染');
    assert.match(entry.textContent ?? '', /围棋/);

    await act(async () => {
      entry.click();
      await sleep(80);
    });
    const panel = dom.window.document.body.querySelector('.gk-panel') as HTMLElement;
    assert.ok(panel, '面板通过 Portal 挂到 body');
    assert.equal(panel.hasAttribute('hidden'), false, '打开后面板可见');
    assert.ok(panel.querySelector('.gw'), '工作台已挂载');
    assert.match(panel.querySelector('[data-gw-settings]')!.textContent ?? '', /棋局设置/);
    assert.match(panel.querySelector('.gw-topbar')!.textContent ?? '', /已连接/);
    assert.ok(calls.some((c) => c.startsWith('POST')), '发生了 RPC');

    // 关闭按钮：必须能把面板收起来
    await act(async () => {
      (panel.querySelector('[aria-label="关闭围棋工作台"]') as HTMLButtonElement).click();
      await sleep(30);
    });
    assert.equal((dom.window.document.body.querySelector('.gk-panel') as HTMLElement).hasAttribute('hidden'), true);

    // 再点侧栏入口：复用已连接的棋局，不重建
    await act(async () => {
      entry.click();
      await sleep(30);
    });
    assert.ok(dom.window.document.body.querySelector('.gk-panel .gw'), '再次打开仍复用已连接的棋局');
  } finally {
    await act(async () => { root.unmount(); });
    dom.window.close();
  }
});

test('client entry: 侧栏收起成 rail 时只显示图标按钮', async () => {
  const dom = installDom();
  const app = dom.window.document.getElementById('app') as HTMLElement;
  installFetch();
  const React = await import('react');
  const SidebarEntry = makePanel(React as never, ReactDOM as never);
  const root = createRoot(app);
  try {
    await act(async () => { root.render(createElement(SidebarEntry as never, { wide: false })); });
    const entry = app.querySelector('.gk-entry') as HTMLButtonElement;
    assert.ok(entry);
    assert.equal(entry.classList.contains('rail'), true);
    assert.equal(entry.querySelector('span'), null, 'rail 态不显示文字');
  } finally {
    await act(async () => { root.unmount(); });
    dom.window.close();
  }
});
