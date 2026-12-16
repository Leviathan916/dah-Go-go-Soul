/**
 * 手数滑块回归（交接问题 2）：快速拖动时
 * 1) 拇指立即跟手（本地拖动状态），不被旧快照拉回；
 * 2) 导航请求防抖，只发最后一次；
 * 3) 最终手数等于最后目标。
 * 用 jsdom + 真 react-dom + 假 fetch 挂载 plugin-ui 的 Workbench。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act } from 'react';

import { Game, pointToSgf } from '@gosoul/core';

const sgf10 = '(;GM[1]SZ[19]KM[7.5]RU[Chinese]' +
  Array.from({ length: 10 }, (_, i) => `;${i % 2 ? 'W' : 'B'}[${pointToSgf({ x: i % 10, y: 1 })}]`).join('') + ')';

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

function installFetch(game: Game, navLog: number[]): void {
  const byNode = new Map<string, { snapshot: unknown; rev: number }>();
  for (let n = 0; n <= 10; n++) {
    game.goToMove(n);
    const s = game.getSnapshot();
    byNode.set(s.currentId, { snapshot: s, rev: n + 1 });
  }
  game.goToMove(0);
  const start = game.getSnapshot();
  (globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: { method?: string; body?: string }) => {
    if (!init || init.method === 'GET') {
      return new Response(JSON.stringify({ events: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (String(url).endsWith('/diag')) return new Response(null, { status: 204 });
    const request = JSON.parse(init.body ?? '{}') as { requestId: string; type: string; payload?: { nodeId?: string } };
    let payload: unknown = {};
    if (request.type === 'sync') {
      payload = {
        snapshot: start, analysisRevision: 0,
        stamp: { bootId: 'host-b', docEpoch: 0, rev: 1 }, sourceInfo: game.sourceInfo, engine,
      };
    } else if (request.type === 'engineStatus') {
      payload = engine;
    } else if (request.type === 'navigate') {
      await sleep(120); // 模拟真实 RPC 往返，暴露拖动期间的竞态与回拉
      const hit = byNode.get(request.payload?.nodeId ?? '');
      navLog.push([...byNode.entries()].find(([, v]) => v.snapshot === hit?.snapshot)?.[1].rev ?? -1);
      payload = hit
        ? { snapshot: hit.snapshot, analysisRevision: 0, stamp: { bootId: 'host-b', docEpoch: 0, rev: hit.rev } }
        : {};
    }
    return new Response(JSON.stringify({ requestId: request.requestId, ok: true, payload }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('client slider: 快速拖动拇指即时跟手，导航防抖只发最后一次，终态等于最后目标', async () => {
  const dom = installDom();
  const app = dom.window.document.getElementById('app') as HTMLElement;
  const game = Game.fromSgf(sgf10);
  const navLog: number[] = [];
  installFetch(game, navLog);

  let captured: { id: string; factory: (require: (id: string) => unknown) => unknown } | null = null;
  (dom.window as unknown as Record<string, unknown>).__ModuleLoader__ = {
    load(mod: { id: string; factory: (require: (id: string) => unknown) => unknown }) { captured = mod; },
  };

  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  await import('../../../plugin-ui/src/client');
  const mod = captured as { id: string; factory: (require: (id: string) => unknown) => unknown } | null;
  assert.ok(mod, 'plugin-ui 客户端已注册');
  const plugin = mod.factory((id: string) => {
    if (id === 'react') return React;
    throw new Error(`意外的模块请求: ${id}`);
  }) as { apply(ctx: unknown): void };

  let mainRender: (() => unknown) | null = null;
  plugin.apply({
    slots: {
      inject: (_name: string, fn: () => unknown) => { fn(); },
      register: (spec: { name: string }, render: () => unknown) => {
        if (spec.name === 'main') mainRender = render;
        return () => {};
      },
    },
    layout: { selectPanel: () => {} },
  });
  assert.ok(mainRender, 'Workbench 已注册');

  const root = createRoot(app);
  try {
    await act(async () => { root.render(mainRender!() as never); await sleep(150); });
    const slider = ([...app.querySelectorAll('input[type="range"]')] as HTMLInputElement[]).find((s) => s.max === '10') as HTMLInputElement;
    assert.ok(slider, '手数滑块存在（max=10）');
    assert.equal(slider.value, '0');

    const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!;
    const drag = async (v: number): Promise<void> => {
      await act(async () => {
        setValue.call(slider, String(v));
        slider.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
        slider.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
      });
    };
    await drag(3);
    await drag(5);
    await drag(8);

    assert.equal(slider.value, '8', '拇指必须即时跟手，不得被旧快照拉回');

    await act(async () => { await sleep(400); });
    assert.equal(navLog.length, 1, `快速拖动只应发最后一次导航请求，实际发了 ${navLog.length} 次`);
    assert.match(app.textContent ?? '', /8\/10 手/, '最终手数必须等于最后目标');
  } finally {
    await act(async () => { root.unmount(); });
    dom.window.close();
  }
});
