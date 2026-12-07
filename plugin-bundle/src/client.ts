/**
 * DSH Web 客户端入口：把 GoWorkbench 挂到 shell.overlay。
 *
 * 浏览器里只有 RemoteGame + HTTP RPC：
 *  - 棋局、引擎、分析全部在宿主持有，UI 不直接碰 Node；
 *  - 事件走 `/api/go-katago/rpc` 的长轮询（页面关闭/插件卸载都会断开）。
 *
 * React 由 DSH 的模块表提供：只能在 factory(require) 里取，不能静态 import，
 * 否则会打进第二份 React。
 */
import { GoWorkbench, RemoteGame } from '@dsh-go/go-board-ui';
import type {
  EngineStatusView, WorkbenchGame, WorkbenchHost, WorkbenchSettings,
} from '@dsh-go/go-board-ui';
import { createHttpTransport } from '@dsh-go/dsh-adapter';
import type { GoRpcEvent } from '@dsh-go/dsh-adapter';

const API = '/api/go-katago/rpc';
const DIAG = '/api/go-katago/diag';
const beacon = (stage: string, detail = ''): void => {
  try {
    void fetch(DIAG, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stage, detail, ua: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 120) : '' }),
    }).catch(() => { /* 诊断失败不影响界面 */ });
  } catch { /* 忽略 */ }
};
try {
  window.addEventListener('error', (event) => beacon('window-error', String(event.message || event.error || '')));
  window.addEventListener('unhandledrejection', (event) => beacon('unhandled-rejection', String(event.reason || '')));
} catch { /* 忽略 */ }

class RpcError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.name = 'RpcError'; this.code = code; }
}

interface UiRpc {
  call<T>(type: string, payload?: unknown): Promise<T>;
  subscribe(listener: (event: GoRpcEvent) => void): () => void;
  close(): void;
}

function createRpc(): UiRpc {
  const transport = createHttpTransport({ endpoint: API, pollMs: 40 });
  let seq = 0;
  return {
    async call<T>(type: string, payload?: unknown): Promise<T> {
      const requestId = `ui-${Date.now().toString(36)}-${++seq}-${Math.random().toString(36).slice(2, 6)}`;
      const response = await transport.call({ requestId, type, payload });
      if (!response.ok) throw new RpcError(response.error?.code ?? 'RPC_ERROR', response.error?.message ?? '请求失败');
      return response.payload as T;
    },
    subscribe: (listener) => transport.subscribe(listener),
    close: () => transport.close?.(),
  };
}

interface ReviewData {
  keyMoves?: Array<{
    moveNumber: number; color: 'B' | 'W'; severity: string; lossScore: number;
    quickLossScore?: number; reasons?: string[]; recommended?: Array<{ move: string }>;
  }>;
}

function mapReview(data: ReviewData | null | undefined): Array<{
  moveNumber: number; color: 'B' | 'W'; severity: string; lossScore: number;
  shallowLoss?: number; recommended?: string; reasons?: string[];
}> {
  return (data?.keyMoves ?? []).map((k) => ({
    moveNumber: k.moveNumber,
    color: k.color,
    severity: k.severity,
    lossScore: Number(k.lossScore ?? 0),
    ...(typeof k.quickLossScore === 'number' ? { shallowLoss: k.quickLossScore } : {}),
    ...(k.recommended?.[0]?.move ? { recommended: k.recommended[0].move } : {}),
    ...(k.reasons?.length ? { reasons: k.reasons } : {}),
  }));
}

interface HostHandle extends WorkbenchHost {
  dispose(): void;
}

function createHost(game: RemoteGame, rpc: UiRpc, workbench: () => GoWorkbench | null | undefined, say: (text: string) => void): HostHandle {
  let status: EngineStatusView | undefined;
  const listeners = new Set<(value: EngineStatusView) => void>();
  const push = (value: EngineStatusView): void => {
    status = value;
    for (const listener of [...listeners]) {
      try { listener(value); } catch { /* 界面异常不影响其他订阅 */ }
    }
  };
  const unsubscribe = rpc.subscribe((event) => {
    if (event.type === 'engineStatus') push(event.payload as EngineStatusView);
  });
  void rpc.call<EngineStatusView>('engineStatus').then(push).catch(() => { /* 首屏失败由界面显示未连接 */ });

  const host: WorkbenchHost = {
    requestAnalysis(req) {
      void rpc.call('requestAnalysis', req).catch((error: Error) => say(`分析请求失败：${error.message}`));
    },
    cancelAnalysis() {
      void rpc.call('cancelAnalysis').catch(() => { /* 忽略 */ });
    },
    analyzeCurrent() {
      const snap = game.getSnapshot();
      void rpc.call('requestAnalysis', { nodeId: snap.currentId, reason: 'manual', mode: workbench()?.getMode() ?? 'review' })
        .catch((error: Error) => say(`分析请求失败：${error.message}`));
    },
    getEngineStatus() { return status; },
    subscribeEngineStatus(listener) {
      listeners.add(listener);
      if (status) listener(status);
      return () => { listeners.delete(listener); };
    },
    startEngine() {
      return rpc.call<EngineStatusView>('engineStart').then(push).catch((error: Error) => say(`启动失败：${error.message}`));
    },
    stopEngine() {
      return rpc.call<EngineStatusView>('engineStop').then(push).catch((error: Error) => say(`停止失败：${error.message}`));
    },
    restartEngine() {
      return rpc.call<EngineStatusView>('engineRestart').then(push).catch((error: Error) => say(`重启失败：${error.message}`));
    },
    applySettings(settings: WorkbenchSettings) {
      return rpc.call<{ info: WorkbenchGame['info']; sourceInfo: WorkbenchGame['info'] }>('setInfo', settings)
        .then((result) => ({ ok: true, info: result.info, sourceInfo: result.sourceInfo }))
        .catch((error: Error) => ({ ok: false, error: error.message }));
    },
    getSourceInfo() { return game.sourceInfo; },
    setAutoAnalyze(enabled) {
      void rpc.call('setAutoAnalyze', { enabled }).catch(() => { /* 忽略 */ });
    },
    setLiveOptions(opts) {
      void rpc.call('setLiveOptions', opts).catch(() => { /* 忽略 */ });
    },
    requestReview() {
      say('正在整盘复盘…');
      void rpc.call<ReviewData>('review', {}).then((data) => {
        workbench()?.setReviewMoves(mapReview(data));
        say('复盘完成');
      }).catch((error: Error) => say(`复盘失败：${error.message}`));
    },
  };
  return {
    ...host,
    dispose() {
      unsubscribe();
      listeners.clear();
    },
  };
}

const CSS = `
[data-slot="sidebar.footer.action"]{display:flex!important;flex-direction:column;width:100%;min-width:0}
.gk-entry{box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;height:38px;margin:2px 0;padding:0 9px;
 border:0;border-radius:10px;background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:14px;line-height:22px;cursor:pointer;overflow:hidden}
.gk-entry:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06))}
.gk-entry>svg{flex:none!important;width:18px!important;height:18px!important;display:block}
.gk-entry>span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.gk-entry.rail{width:36px;height:36px;margin:8px auto 10px;padding:0;justify-content:center;border-radius:50%;gap:0}
.gk-backdrop{position:fixed;inset:0;background:rgba(8,10,14,.3);z-index:2147482999}
.gk-panel[hidden]{display:none}
.gk-panel{position:fixed;z-index:2147483000;display:flex;flex-direction:column;overflow:hidden;right:10px;top:10px;bottom:10px;
 width:min(720px,calc(100vw - 20px));background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#111);
 border:1px solid var(--dsw-alias-border-l2,#cfd7d4);border-radius:14px;box-shadow:0 18px 60px rgba(0,0,0,.42)}
.gk-grip{display:none}
.gk-head{display:flex;align-items:center;gap:8px;flex:none;height:44px;padding:0 10px 0 14px;border-bottom:1px solid var(--dsw-alias-border-l2,#cfd7d4)}
.gk-title{font-weight:700;font-size:14px}
.gk-sub{font-size:11px;opacity:.6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.gk-spacer{flex:1}
.gk-close{flex:none;width:38px;height:38px;border:0;border-radius:9px;background:transparent;color:inherit;font-size:22px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center}
.gk-close:hover{background:rgba(127,127,127,.16)}
.gk-body{flex:1;min-height:0;overflow:auto;padding-bottom:env(safe-area-inset-bottom,0px)}
.gk-body .gw{min-height:100%;border-radius:0;padding:8px;gap:8px;font-size:13px}
.gk-body .gw .gw-card{padding:8px 10px;border-radius:8px}
.gk-error{margin:10px;padding:9px 11px;border-radius:8px;border:1px solid #d23b2f;background:rgba(210,59,47,.08);color:#d23b2f;font-size:12px}
.gk-loading{padding:18px;opacity:.7;font-size:13px}
@media (max-width:760px){
 .gk-panel{right:0;left:0;bottom:0;top:auto;width:auto;height:auto;max-height:min(82dvh,760px);border-radius:16px 16px 0 0;border-bottom:0}
 .gk-grip{display:block;width:38px;height:4px;margin:7px auto 0;border-radius:2px;background:var(--dsw-alias-border-l3,#cbd2da);flex:none}
 .gk-head{height:46px;padding:0 4px 0 14px;position:sticky;top:0;z-index:2;background:var(--dsw-alias-bg-layer-1,#fff);border-bottom:1px solid var(--dsw-alias-border-l2,#cfd7d4)}
 .gk-body .gw{padding:6px;min-height:0}
 .gk-body{max-height:calc(min(82dvh,760px) - 60px)}
}
`;

type AnyReact = {
  createElement: (type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]) => unknown;
  useState: <T>(initial: T) => [T, (value: T | ((prev: T) => T)) => void];
  useEffect: (effect: () => void | (() => void), deps?: unknown[]) => void;
  useRef: <T>(initial: T) => { current: T };
  Fragment: unknown;
};

type AnyReactDom = { createPortal?: (node: unknown, container: Element) => unknown };

let firstRenderLogged = false;

export function makePanel(React: AnyReact, ReactDOM?: AnyReactDom) {
  const h = React.createElement;
  const { useEffect, useRef, useState } = React;
  const Fragment = (React as unknown as { Fragment: unknown }).Fragment;
  const icon = h('svg', { viewBox: '0 0 20 20', width: 18, height: 18, 'aria-hidden': 'true' },
    h('rect', { x: 1, y: 1, width: 18, height: 18, rx: 3, fill: '#dcb35c' }),
    h('path', { d: 'M6 2V18M10 2V18M14 2V18M2 6H18M2 10H18M2 14H18', stroke: '#6b4f1d', strokeWidth: 0.8 }),
    h('circle', { cx: 14, cy: 6, r: 3.3, fill: '#111' }),
    h('circle', { cx: 6, cy: 14, r: 3.3, fill: '#fff', stroke: '#777', strokeWidth: 0.8 }));

  function Panel(props: { open: boolean; onClose: () => void }): unknown {
    if (!firstRenderLogged) { firstRenderLogged = true; beacon('render'); }
    const [attempt, setAttempt] = useState(0);
    const [phase, setPhase] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
    const [error, setError] = useState('');
    const [toast, setToast] = useState('');
    const bodyRef = useRef<HTMLDivElement | null>(null);
    const wbRef = useRef<GoWorkbench | null>(null);
    const hostRef = useRef<HostHandle | null>(null);
    const rpcRef = useRef<UiRpc | null>(null);
    const gameRef = useRef<RemoteGame | null>(null);
    const bootedRef = useRef(false);
    const disposedRef = useRef(false);
    const open = props.open;

    const teardown = (): void => {
      wbRef.current?.destroy();
      hostRef.current?.dispose();
      gameRef.current?.dispose();
      rpcRef.current?.close();
      wbRef.current = null; hostRef.current = null; gameRef.current = null; rpcRef.current = null;
    };

    // 只在“首次打开（或重试）”时连接；关闭面板不销毁棋局与引擎会话。
    useEffect(() => {
      if (!open || bootedRef.current) return;
      bootedRef.current = true;
      setPhase('loading');
      const rpc = createRpc();
      rpcRef.current = rpc;
      void RemoteGame.connect(rpc).then((game) => {
        if (disposedRef.current || !bodyRef.current) { game.dispose(); rpc.close(); return; }
        gameRef.current = game;
        const host = createHost(game, rpc, () => wbRef.current, (text) => setToast(text));
        hostRef.current = host;
        wbRef.current = new GoWorkbench({
          container: bodyRef.current,
          game: game as unknown as WorkbenchGame,
          host,
          mode: 'review',
          theme: 'auto',
        });
        setPhase('ready');
      }).catch((err: Error) => {
        if (disposedRef.current) return;
        setError(err.message || String(err));
        setPhase('error');
      });
    }, [open, attempt]);

    useEffect(() => () => {
      disposedRef.current = true;
      teardown();
    }, []);

    useEffect(() => {
      if (!toast) return;
      const timer = setTimeout(() => setToast(''), 3200);
      return () => clearTimeout(timer);
    }, [toast]);

    const retry = (): void => {
      teardown();
      bootedRef.current = false;
      setError('');
      setPhase('idle');
      setAttempt((n) => n + 1);
    };

    return h('section', {
      className: 'gk-panel', hidden: !open, 'aria-label': '围棋工作台', 'aria-modal': 'true', role: 'dialog',
    },
      h('div', { className: 'gk-grip', 'aria-hidden': 'true' }),
      h('header', { className: 'gk-head' },
        h('span', { className: 'gk-title' }, '围棋工作台'),
        h('span', { className: 'gk-sub' }, 'KataGo · 真实引擎'),
        h('span', { className: 'gk-spacer' }),
        toast ? h('span', { className: 'gk-sub' }, toast) : null,
        h('button', {
          type: 'button', className: 'gk-close', onClick: props.onClose,
          'aria-label': '关闭围棋工作台', title: '关闭（Esc）',
        }, '×'),
      ),
      phase === 'error'
        ? h('div', { className: 'gk-error' },
          `连接宿主失败：${error}`,
          h('button', { type: 'button', className: 'gk-icon', onClick: retry, title: '重试' }, '重试'))
        : null,
      phase === 'loading' ? h('div', { className: 'gk-loading' }, '正在连接宿主棋局与引擎…') : null,
      h('div', { className: 'gk-body', ref: bodyRef }),
    );
  }

  function SidebarEntry(props: { wide?: boolean }): unknown {
    const [open, setOpen] = useState(false);
    const [everOpened, setEverOpened] = useState(false);
    const wide = props && props.wide === true;

    useEffect(() => {
      if (!open) return;
      const onKey = (event: { key?: string }): void => { if (event.key === 'Escape') setOpen(false); };
      window.addEventListener('keydown', onKey as never);
      return () => window.removeEventListener('keydown', onKey as never);
    }, [open]);

    const toggle = (): void => { setEverOpened(true); setOpen((value) => !value); };
    const button = h('button', {
      type: 'button',
      className: wide ? 'gk-entry' : 'gk-entry rail',
      title: '围棋工作台',
      'aria-label': '打开围棋工作台',
      'aria-pressed': open,
      onClick: toggle,
    }, icon, wide ? h('span', null, '围棋') : null);

    let panel: unknown = null;
    if (everOpened) {
      const node = h(Panel, { open, onClose: () => setOpen(false) });
      panel = ReactDOM && typeof ReactDOM.createPortal === 'function'
        ? ReactDOM.createPortal(node, document.body)
        : node;
      panel = h(Fragment, null,
        open ? h('div', { className: 'gk-backdrop', onClick: () => setOpen(false) }) : null, panel);
    }
    return h(Fragment, null, h('style', { 'data-gk': '' }, CSS), button, panel);
  }
  return SidebarEntry;
}

declare global {
  interface Window {
    __ModuleLoader__: {
      load(mod: { id: string; factory: (require: (id: string) => unknown) => unknown }): void;
    };
  }
}

beacon('module');
if (typeof window !== 'undefined' && window.__ModuleLoader__) {
  window.__ModuleLoader__.load({
    id: 'dsh-go-katago',
  factory(require) {
    beacon('factory');
    const React = require('react') as AnyReact;
    const ReactDOM = require('react-dom') as AnyReactDom;
    const SidebarEntry = makePanel(React, ReactDOM);
    return {
      inject: ['slots'],
      apply(ctx: { slots: { inject(name: string, fn: () => unknown): unknown; register(options: Record<string, unknown>, component: unknown): unknown } }) {
        beacon('apply');
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action', id: 'go-katago-board', key: 'go-katago', order: 18, label: () => '围棋',
        }, SidebarEntry));
      },
    };
    },
  });
}
