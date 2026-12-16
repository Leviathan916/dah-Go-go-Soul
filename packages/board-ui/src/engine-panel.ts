/**
 * 引擎连接面板：状态灯、真实摘要、启停/重启、分析/取消、最近日志抽屉。
 *
 * 状态只能来自 WorkbenchHost 的状态订阅（实施书 §4.1），
 * 按钮可用性完全由真实状态决定（§4.2），不通过“点了按钮”反推状态。
 */
import { escapeXml } from './geometry';
import type { EngineStateView, EngineStatusView } from './contracts';

export interface EngineStateMeta {
  label: string;
  tone: 'gray' | 'blue' | 'green' | 'red' | 'amber';
  hint: string;
}

export const ENGINE_STATE_META: Record<EngineStateView, EngineStateMeta> = {
  stopped: { label: '未连接', tone: 'gray', hint: '进程未运行或已完全终止' },
  starting: { label: '正在启动', tone: 'blue', hint: '启动指令发送中，加载模型权重' },
  ready: { label: '已连接', tone: 'green', hint: '管道建立完毕，等待/处理分析任务' },
  restarting: { label: '正在重启', tone: 'blue', hint: '终止当前进程并重新拉起新实例' },
  stopping: { label: '正在停止', tone: 'gray', hint: '发送退出指令中' },
  failed: { label: '启动失败', tone: 'red', hint: '进程退出码异常或引擎初始化崩溃' },
};

export type EngineAction = 'start' | 'stop' | 'restart' | 'analyze' | 'cancel';

export interface EngineView {
  available: boolean;
  state: EngineStateView;
  label: string;
  tone: EngineStateMeta['tone'];
  hint: string;
  summary: string;
  error: string | null;
  buttons: Record<EngineAction, { enabled: boolean; label: string; loading?: boolean }>;
  logs: Array<{ ts: number; level: 'info' | 'warn' | 'error'; text: string }>;
  queueText: string;
  autoAnalyze: boolean;
}

const EMPTY_STATUS: EngineStatusView = { state: 'stopped', queue: { pending: 0, inFlight: 0, delayed: 0 }, recentLogs: [] };

function queueText(queue: EngineStatusView['queue']): string {
  const busy = queue.inFlight > 0;
  return `排队 ${queue.pending} · 计算中 ${queue.inFlight}${queue.delayed > 0 ? ` · 延迟 ${queue.delayed}` : ''}${busy ? '' : ' · 空闲'}`;
}

export function engineView(status: EngineStatusView | undefined): EngineView {
  const available = status !== undefined;
  const s = status ?? EMPTY_STATUS;
  const meta = ENGINE_STATE_META[s.state];
  const parts: string[] = [];
  if (s.pid !== undefined) parts.push(`PID ${s.pid}`);
  parts.push(queueText(s.queue));
  if (s.version) parts.push(`v${s.version}`);
  if (s.model) parts.push(s.model);
  if (s.backend) parts.push(s.backend);
  const queue = s.queue;
  const busy = queue.pending + queue.inFlight + queue.delayed > 0;
  const ready = s.state === 'ready';
  const can = (enabled: boolean): boolean => available && enabled;
  return {
    available,
    state: s.state,
    label: meta.label,
    tone: meta.tone,
    hint: meta.hint,
    summary: parts.join(' · '),
    error: s.error ?? null,
    queueText: queueText(queue),
    autoAnalyze: s.autoAnalyze !== false,
    logs: [...(s.recentLogs ?? [])].slice(-20).reverse(),
    buttons: {
      start: { enabled: can(s.state === 'stopped' || s.state === 'failed'), label: s.state === 'failed' ? '重试启动' : '启动引擎', loading: s.state === 'starting' },
      stop: { enabled: can(ready || s.state === 'starting' || s.state === 'restarting' || s.state === 'failed'), label: '停止' },
      restart: { enabled: can(ready), label: '重启' },
      analyze: { enabled: can(ready), label: '分析当前局面' },
      cancel: { enabled: can(ready && busy), label: '取消当前分析' },
    },
  };
}

export function renderEngineHtml(status: EngineStatusView | undefined, opts: { logsOpen?: boolean } = {}): string {
  const vm = engineView(status);
  const logsOpen = opts.logsOpen === true;
  const btn = (act: EngineAction) => {
    const b = vm.buttons[act];
    return `<button type="button" class="gw-btn" data-act="engine-${act}"${b.enabled ? '' : ' disabled'}` +
      `${b.loading ? ' aria-busy="true"' : ''}>${b.loading ? '启动中…' : escapeXml(b.label)}</button>`;
  };
  const logs = vm.logs.length
    ? vm.logs.map((entry) => {
      const time = new Date(entry.ts).toLocaleTimeString('zh-CN', { hour12: false });
      return `<li class="gw-log gw-log-${entry.level}"><span class="gw-log-time">${escapeXml(time)}</span><span class="gw-log-text">${escapeXml(entry.text)}</span></li>`;
    }).join('')
    : '<li class="gw-log gw-log-empty">暂无引擎日志</li>';
  return `<section class="gw-card gw-engine" data-gw-engine>
    <div class="gw-card-head">
      <span class="gw-card-title">引擎连接</span>
      <span class="gw-dot" data-tone="${vm.tone}" aria-hidden="true"></span>
      <b class="gw-engine-state">${escapeXml(vm.available ? vm.label : '未连接')}</b>
      <span class="gw-field-hint">${escapeXml(vm.available ? vm.hint : '当前页面没有收到宿主状态')}</span>
    </div>
    ${vm.error ? `<div class="gw-form-error" role="alert">${escapeXml(vm.error)}</div>` : ''}
    <div class="gw-engine-summary" title="引擎只读摘要">${escapeXml(vm.summary)}</div>
    <div class="gw-engine-actions">
      ${btn('start')}${btn('stop')}${btn('restart')}${btn('analyze')}${btn('cancel')}
    </div>
    <div class="gw-engine-auto">
      <label class="gw-check"><input type="checkbox" data-act="auto-toggle" ${vm.autoAnalyze ? 'checked' : ''} /> 自动分析</label>
      <span class="gw-field-hint">关闭后翻谱/落子不自动请求；手动分析仍可用</span>
    </div>
    <details class="gw-logs" data-act="engine-logs" ${logsOpen ? 'open' : ''}>
      <summary>最近引擎日志 / 诊断（${vm.logs.length}）</summary>
      <ul class="gw-log-list">${logs}</ul>
    </details>
  </section>`;
}
