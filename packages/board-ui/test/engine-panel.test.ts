import test from 'node:test';
import assert from 'node:assert/strict';

import { ENGINE_STATE_META, engineView, renderEngineHtml } from '../src/index';
import type { EngineStatusView } from '../src/index';

function status(over: Partial<EngineStatusView> = {}): EngineStatusView {
  return {
    state: 'ready',
    pid: 12345,
    queue: { pending: 0, inFlight: 1, delayed: 0 },
    model: 'g170-b6c96.bin.gz',
    backend: 'CPU',
    version: '1.18.2',
    recentLogs: [],
    autoAnalyze: true,
    live: { maxVisits: 200, topN: 8, includeOwnership: true, partialEverySec: 0.5, debounceMs: 120 },
    ...over,
  };
}

test('engine: 六种状态的中文名与颜色映射完整', () => {
  const expected = {
    stopped: ['未连接', 'gray'], starting: ['正在启动', 'blue'], ready: ['已连接', 'green'],
    restarting: ['正在重启', 'blue'], stopping: ['正在停止', 'gray'], failed: ['启动失败', 'red'],
  } as const;
  for (const [state, [label, tone]] of Object.entries(expected)) {
    assert.equal(ENGINE_STATE_META[state as keyof typeof ENGINE_STATE_META].label, label);
    assert.equal(ENGINE_STATE_META[state as keyof typeof ENGINE_STATE_META].tone, tone);
    assert.equal(engineView(status({ state: state as EngineStatusView['state'] })).label, label);
  }
});

test('engine: 未连接时启动可用，分析禁用并给出明确提示', () => {
  const vm = engineView(status({ state: 'stopped', pid: undefined }));
  assert.equal(vm.available, true);
  assert.equal(vm.buttons.start.enabled, true);
  assert.equal(vm.buttons.stop.enabled, false);
  assert.equal(vm.buttons.restart.enabled, false);
  assert.equal(vm.buttons.analyze.enabled, false);
  assert.equal(vm.buttons.cancel.enabled, false);

  const missing = engineView(undefined);
  assert.equal(missing.available, false);
  assert.equal(missing.buttons.start.enabled, false, '没有宿主状态时不得假装能启动');
  assert.match(renderEngineHtml(undefined), /当前页面没有收到宿主状态/);
});

test('engine: 启动中禁止重复启动；运行中给出停止/重启/分析', () => {
  const starting = engineView(status({ state: 'starting' }));
  assert.equal(starting.buttons.start.enabled, false);
  assert.equal(starting.buttons.start.loading, true);
  assert.equal(starting.buttons.analyze.enabled, false);

  const ready = engineView(status());
  assert.deepEqual(
    { start: ready.buttons.start.enabled, stop: ready.buttons.stop.enabled, restart: ready.buttons.restart.enabled, analyze: ready.buttons.analyze.enabled },
    { start: false, stop: true, restart: true, analyze: true },
  );
});

test('engine: 有在途/排队任务时取消按钮可用，空闲时禁用', () => {
  assert.equal(engineView(status({ queue: { pending: 0, inFlight: 1, delayed: 0 } })).buttons.cancel.enabled, true);
  assert.equal(engineView(status({ queue: { pending: 2, inFlight: 0, delayed: 0 } })).buttons.cancel.enabled, true);
  assert.equal(engineView(status({ queue: { pending: 0, inFlight: 0, delayed: 0 } })).buttons.cancel.enabled, false);
});

test('engine: restarting/stopping 状态不提供手动启动', () => {
  for (const state of ['restarting', 'stopping'] as const) {
    const vm = engineView(status({ state }));
    assert.equal(vm.buttons.start.enabled, false, state);
    assert.equal(vm.buttons.analyze.enabled, false, state);
  }
});

test('engine: failed 显示重试启动与错误摘要，最近日志倒序展示', () => {
  const vm = engineView(status({
    state: 'failed',
    pid: undefined,
    error: '退出码 1：模型文件缺失',
    recentLogs: [
      { ts: 1, level: 'info', text: '第一条' },
      { ts: 2, level: 'error', text: '退出码 1：模型文件缺失' },
    ],
  }));
  assert.equal(vm.buttons.start.label, '重试启动');
  assert.equal(vm.buttons.start.enabled, true);
  assert.equal(vm.error, '退出码 1：模型文件缺失');
  assert.equal(vm.logs[0]!.text, '退出码 1：模型文件缺失', '最新日志在前');
  const html = renderEngineHtml(status({ state: 'failed', error: '退出码 1：模型文件缺失' }), { logsOpen: true });
  assert.match(html, /重试启动/);
  assert.match(html, /<details class="gw-logs" data-act="engine-logs" open>/);
  assert.match(html, /退出码 1：模型文件缺失/);
});

test('engine: 只读摘要含 PID/队列/版本/模型/后端，并进行 HTML 转义', () => {
  const vm = engineView(status());
  assert.match(vm.summary, /PID 12345/);
  assert.match(vm.summary, /排队 0 · 计算中 1/);
  assert.match(vm.summary, /v1\.18\.2/);
  assert.match(vm.summary, /g170-b6c96\.bin\.gz/);
  assert.match(vm.summary, /CPU/);
  const html = renderEngineHtml(status({ error: '<img onerror=alert(1)>' }));
  assert.doesNotMatch(html, /<img onerror/);
  assert.match(html, /&lt;img onerror=alert\(1\)&gt;/);
});

test('engine: 自动分析开关反映真实状态', () => {
  const off = renderEngineHtml(status({ autoAnalyze: false }));
  assert.match(off, /data-act="auto-toggle"/);
  assert.doesNotMatch(off, /data-act="auto-toggle" checked/);
  assert.match(renderEngineHtml(status({ autoAnalyze: true })), /data-act="auto-toggle" checked/);
});
