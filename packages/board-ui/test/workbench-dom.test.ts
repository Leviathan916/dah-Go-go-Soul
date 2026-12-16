import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { Game, pointToSgf, type Evaluation } from '@gosoul/core';
import { GoWorkbench } from '../src/index';
import type { EngineStatusView, WorkbenchHost } from '../src/index';

const sgf = '(;GM[1]SZ[19]KM[6.5]RU[Japanese];B[pd];W[dd];B[pq];W[dp];B[fq];W[cn])';

function evaluation(): Evaluation {
  return {
    turn: 2, toPlay: 'B', visits: 200, winrate: 0.58, scoreLead: 3.2,
    candidates: [
      { move: { x: 3, y: 3 }, gtp: 'D16', order: 0, visits: 120, winrate: 0.58, scoreLead: 3.2, prior: 0.2, pv: [{ x: 3, y: 3 }] },
      { move: { x: 15, y: 15 }, gtp: 'Q4', order: 1, visits: 80, winrate: 0.54, scoreLead: 2.1, prior: 0.1, pv: [{ x: 15, y: 15 }] },
    ],
    ownership: Array.from({ length: 361 }, (_, i) => (i < 180 ? 0.7 : -0.7)),
    isFinal: true,
    size: { w: 19, h: 19 },
    metadata: { perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction', rules: 'japanese', komi: 6.5, isFinal: true, visits: 200, analyzedAt: 0 },
  };
}

function engineStatus(state: EngineStatusView['state'] = 'ready'): EngineStatusView {
  return {
    state, pid: 4321, queue: { pending: 0, inFlight: 0, delayed: 0 },
    model: 'g170.bin.gz', version: '1.18.2', recentLogs: [], autoAnalyze: true,
    live: { maxVisits: 300, topN: 8, includeOwnership: true, partialEverySec: 0.5, debounceMs: 120 },
  };
}

function setup(state: EngineStatusView['state'] = 'ready') {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="app"></div></body></html>');
  const doc = dom.window.document;
  (globalThis as unknown as { window: unknown }).window = dom.window;
  (globalThis as unknown as { document: unknown }).document = doc;
  const app = doc.getElementById('app') as HTMLElement;
  const game = Game.fromSgf(sgf);
  const analyzed: Array<{ nodeId: string; reason: string }> = [];
  const applied: Array<{ komi?: number; rules?: string }> = [];
  let statusListener: ((s: EngineStatusView) => void) | undefined;
  const host: WorkbenchHost = {
    requestAnalysis(req) { analyzed.push({ nodeId: req.nodeId, reason: req.reason }); },
    cancelAnalysis() {},
    analyzeCurrent() { analyzed.push({ nodeId: game.current.id, reason: 'manual' }); },
    getEngineStatus() { return engineStatus(state); },
    subscribeEngineStatus(listener) { statusListener = listener; return () => { statusListener = undefined; }; },
    startEngine() {},
    stopEngine() {},
    restartEngine() {},
    applySettings(settings) { applied.push(settings); game.setInfo(settings); return { ok: true }; },
    getSourceInfo() { return game.sourceInfo; },
    setAutoAnalyze() {},
    setLiveOptions() {},
  };
  const wb = new GoWorkbench({ container: app, game, host, mode: 'review' });
  return { dom, doc, app, game, host, wb, analyzed, applied, status: () => statusListener };
}

const flush = () => new Promise((r) => setTimeout(r, 20));

test('workbench DOM: 设置/引擎/控制条/实时分析面板都挂载出来', () => {
  const { app, wb } = setup();
  try {
    assert.match(app.innerHTML, /棋局设置/);
    assert.match(app.innerHTML, /引擎连接/);
    assert.match(app.innerHTML, /已连接/);
    assert.match(app.innerHTML, /自动/);
    assert.match(app.querySelector('.gw-topbar')!.textContent ?? '', /PID 4321/);
    assert.match(app.querySelector('[data-gw-settings]')!.innerHTML, /data-field="komi"/);
    assert.match(app.querySelector('[data-gw-settings]')!.innerHTML, /当前生效：日本规则 · 贴目 6\.5/);
    assert.ok(app.querySelector('.gw-board svg'), 'board rendered');
    assert.ok(app.querySelector('.gc'), 'chart rendered');
    assert.equal(app.querySelector('[data-act="analyze-current"]')!.hasAttribute('disabled'), false);
  } finally { wb.destroy(); }
});

test('workbench DOM: 修改贴目 → 未应用提示 → 应用后调用宿主并重新分析', async () => {
  const { app, wb, game, analyzed, applied, dom } = setup();
  try {
    const input = app.querySelector('[data-field="komi"]') as HTMLInputElement;
    input.value = '7.5';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    assert.match(app.querySelector('.gw-dirty')!.textContent ?? '', /有未应用的棋局设置/);

    (app.querySelector('[data-act="settings-apply"]') as HTMLButtonElement).click();
    await flush();
    assert.deepEqual(applied.at(-1), { komi: 7.5, rules: 'japanese' });
    assert.equal(game.info.komi, 7.5);
    assert.equal(app.querySelector('.gw-dirty'), null, '应用后脏提示消失');
    assert.ok(analyzed.some((a) => a.reason === 'settings' && a.nodeId === game.current.id), '应用后请求重新分析');
  } finally { wb.destroy(); }
});

test('workbench DOM: 快捷预设只填草稿，点还原可回到生效值', async () => {
  const { app, wb, game, applied } = setup();
  try {
    (app.querySelector('[data-act="settings-preset"][data-preset="chinese"]') as HTMLButtonElement).click();
    assert.match(app.querySelector('.gw-dirty')!.textContent ?? '', /贴目 6\.5 → 7\.5/);
    assert.equal(game.info.komi, 6.5, '预设不直接生效');
    (app.querySelector('[data-act="settings-restore"]') as HTMLButtonElement).click();
    assert.equal(app.querySelector('.gw-dirty'), null);
    assert.equal(applied.length, 0);
  } finally { wb.destroy(); }
});

test('workbench DOM: 焦点在贴目输入框时方向键不翻谱，离开后恢复', () => {
  const { app, wb, game, dom } = setup();
  try {
    game.goToMove(3);
    const before = game.current.id;
    const input = app.querySelector('[data-field="komi"]') as HTMLInputElement;
    input.focus();
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assert.equal(game.current.id, before, '输入框内不触发棋盘快捷键');

    app.focus();
    app.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assert.notEqual(game.current.id, before, '棋盘根节点上方向键仍然可用');
  } finally { wb.destroy(); }
});

test('workbench DOM: 改贴目后旧评估显示为「旧数据 / 待更新」', async () => {
  const { app, wb, game } = setup();
  try {
    game.evalCache.set(game.current.id, evaluation());
    await flush();
    assert.match(app.querySelector('[data-gw-live]')!.textContent ?? '', /已完成/);
    game.setInfo({ komi: 8.5 });
    await flush();
    assert.match(app.querySelector('[data-gw-live]')!.textContent ?? '', /旧数据 \/ 待更新/);
    assert.equal(app.querySelectorAll('.gw-cand').length, 2, '旧候选仍保留展示');
  } finally { wb.destroy(); }
});

test('workbench DOM: 打谱模式隐藏实时分析与曲线，不出现 AI 胜率', async () => {
  const { app, wb, game } = setup();
  try {
    game.evalCache.set(game.current.id, evaluation());
    await flush();
    assert.match(app.querySelector('[data-gw-live]')!.textContent ?? '', /黑胜率/);
    wb.setMode('kifu');
    assert.equal((app.querySelector('[data-gw-live]') as HTMLElement).hidden, true);
    assert.equal((app.querySelector('.gw-chart') as HTMLElement).hidden, true);
    assert.doesNotMatch(app.querySelector('.gw-console')!.textContent ?? '', /黑胜率/);
    assert.match(app.querySelector('.gw-info')!.textContent ?? '', /打谱防剧透/);
  } finally { wb.destroy(); }
});

test('workbench DOM: 折叠控制台只保留棋盘', () => {
  const { app, wb } = setup();
  try {
    (app.querySelector('[data-act="console-toggle"]') as HTMLButtonElement).click();
    assert.equal(app.classList.contains('gw-console-collapsed'), true);
    assert.equal((app.querySelector('.gw-console') as HTMLElement).closest('.gw-right') !== null, true);
    (app.querySelector('[data-act="console-toggle"]') as HTMLButtonElement).click();
    assert.equal(app.classList.contains('gw-console-collapsed'), false);
  } finally { wb.destroy(); }
});

test('workbench DOM: 引擎未就绪时不占用自动分析，就绪后补上', async () => {
  const { wb, analyzed, status } = setup('starting');
  try {
    assert.equal(analyzed.length, 0, '启动中不提交自动分析');
    status()?.({ ...engineStatus(), state: 'ready' });
    await flush();
    assert.ok(analyzed.some((a) => a.reason === 'navigate'), '引擎就绪后自动补一次分析');
  } finally { wb.destroy(); }
});

test('workbench DOM: 引擎状态变化实时更新控制条与引擎面板', () => {
  const { app, wb, status } = setup();
  try {
    status()?.({ ...engineStatus(), state: 'failed', error: '模型文件缺失', pid: undefined });
    assert.match(app.querySelector('.gw-topbar')!.textContent ?? '', /启动失败/);
    assert.match(app.querySelector('[data-gw-engine]')!.textContent ?? '', /模型文件缺失/);
    assert.equal(app.querySelector('[data-act="analyze-current"]')!.hasAttribute('disabled'), true, '失败时禁用分析');
  } finally { wb.destroy(); }
});

test('workbench DOM: 销毁后不再接收棋局/引擎更新', () => {
  const { app, wb, game, status } = setup();
  const listener = status();
  wb.destroy();
  assert.equal(app.innerHTML, '');
  assert.doesNotThrow(() => { game.goToMove(2); listener?.({ ...engineStatus(), state: 'stopped' }); });
});

test('workbench DOM: 无变化的模式/工具栏区块在重渲染时保持节点身份', async () => {
  const { app, wb, game } = setup();
  try {
    game.goToMove(3);
    await flush();
    const modeBtn = app.querySelector('.gw-modes button');
    const toolBtn = app.querySelector('.gw-btns button');
    assert.ok(modeBtn && toolBtn, '模式与工具栏按钮已渲染');
    const stonesBefore = app.querySelectorAll('.gb-stone').length;

    game.goToMove(5);
    await flush();
    assert.notEqual(app.querySelectorAll('.gb-stone').length, stonesBefore, '局面确实更新并触发了重渲染');
    assert.equal(app.querySelector('.gw-modes button'), modeBtn, '模式区块无变化，不应重建');
    assert.equal(app.querySelector('.gw-btns button'), toolBtn, '工具栏无变化，不应重建');
  } finally { wb.destroy(); }
});
