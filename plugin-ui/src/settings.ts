/** 棋魂设置页（DSH settings.section）：引擎状态、一键部署、UI 模式、棋谱库。 */
import { createHttpTransport } from '@gosoul/dsh-adapter';

interface RpcEvent { seq: number; type: string; payload: unknown; analysisRevision: number }
interface Rpc { call<T>(type: string, payload?: unknown): Promise<T>; subscribe(listener: (e: RpcEvent) => void): () => void }

export interface SettingsPageDeps {
  React: typeof import('react');
  h: typeof import('react').createElement;
  onOpenWorkbench: () => void;
}

const UI_MODE_KEY = 'gosoul.uiMode';
const PENDING_SGF_KEY = 'gosoul.pendingSgf';

function diag(stage: string, detail: unknown = ''): void {
  try {
    void fetch('/api/go-katago/diag', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stage: `settings:${stage}`, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) }),
    }).catch(() => {});
  } catch { /* 忽略 */ }
}

export function createSettingsPage(deps: SettingsPageDeps) {
  const { React, h } = deps;

  class Boundary extends React.Component<{ children?: unknown }, { error: Error | null }> {
    constructor(props: { children?: unknown }) { super(props); this.state = { error: null }; }
    static getDerivedStateFromError(error: Error): { error: Error } { return { error }; }
    override componentDidCatch(error: Error): void { diag('render-error', error.message); }
    override render(): any {
      if (this.state.error) return deps.h('pre', { style: { padding: 12, whiteSpace: 'pre-wrap', color: '#ffb4a8' } }, `棋魂设置页渲染失败：${this.state.error.message}`);
      return this.props.children;
    }
  }

  function SettingsPage(owner?: { close?: () => void }): any {
    const [engine, setEngine] = React.useState<{ state: string; version?: string; model?: string; backend?: string; error?: string } | null>(null);
    const [deploy, setDeploy] = React.useState<{ status: string; message: string; version?: string; task_id?: string | null; installDir?: string; error?: string } | null>(null);
    const [entries, setEntries] = React.useState<Array<{ id: string; name: string; source: string; createdAt: string; moveCount: number; black: string; white: string; cursorNodeId?: string; cursorPath?: Array<{ color: 'B' | 'W'; point: { x: number; y: number } | null }> }>>([]);
    const [error, setError] = React.useState('');
    const [busy, setBusy] = React.useState('');
    const [mode, setModeState] = React.useState<'mobile' | 'desktop'>(() => {
      try { return localStorage.getItem(UI_MODE_KEY) === 'desktop' ? 'desktop' : 'mobile'; } catch { return 'mobile'; }
    });
    const rpcRef = React.useRef<Rpc | null>(null);
    React.useEffect(() => { diag('mounted'); return () => diag('unmounted'); }, []);

    const call = async <T,>(type: string, payload?: unknown): Promise<T | undefined> => {
      try { return await rpcRef.current!.call<T>(type, payload); }
      catch (e) { setError(e instanceof Error ? e.message : String(e)); return undefined; }
    };

    const refresh = async (): Promise<void> => {
      const [eng, dep, lib] = await Promise.all([
        call<typeof engine>('engineStatus'),
        call<typeof deploy>('deployStatus'),
        call<{ entries: typeof entries }>('libraryList'),
      ]);
      if (eng) setEngine(eng);
      if (dep) setDeploy(dep);
      if (lib) setEntries(lib.entries);
    };

    React.useEffect(() => {
      const transport = createHttpTransport({ endpoint: '/api/gosoul/rpc', pollMs: 500 });
      let seq = 0;
      const rpc: Rpc = {
        async call<T>(type: string, payload?: unknown): Promise<T> {
          const response = await transport.call({ requestId: `settings-${Date.now().toString(36)}-${++seq}`, type, payload });
          if (!response.ok) throw new Error(response.error?.message ?? `RPC ${type} 失败`);
          return response.payload as T;
        },
        subscribe: transport.subscribe,
      };
      rpcRef.current = rpc;
      const off = rpc.subscribe((event) => { if (event.type === 'engineStatus') setEngine(event.payload as typeof engine); });
      void refresh();
      return () => { off(); transport.close?.(); };
    }, []);

    const setMode = (next: 'mobile' | 'desktop'): void => {
      setModeState(next);
      try { localStorage.setItem(UI_MODE_KEY, next); window.dispatchEvent(new CustomEvent('gosoul-ui-mode', { detail: next })); } catch { /* 隐私模式 */ }
    };

    const install = async (): Promise<void> => {
      setBusy('install');
      setError('');
      try {
        const result = await call<typeof deploy>('deployInstall');
        if (result) setDeploy(result);
        await refresh();
      } finally { setBusy(''); }
    };

    const openWorkbench = (): void => {
      try { owner?.close?.(); } catch { /* 设置外壳已关闭 */ }
      // 设置弹窗关闭和主面板切换在同一个 tick 会抢导航，延后一拍。
      setTimeout(() => {
        try { deps.onOpenWorkbench(); diag('open-workbench', 'ok'); }
        catch (e) { diag('open-workbench-fail', e instanceof Error ? e.message : String(e)); }
      }, 80);
    };

    const loadEntry = async (id: string): Promise<void> => {
      setBusy(`load:${id}`);
      setError('');
      try {
        const loaded = await call<{ sgf: string; entry?: { cursorNodeId?: string; cursorPath?: Array<{ color: 'B' | 'W'; point: { x: number; y: number } | null }>; cursorMoveNumber?: number } }>('libraryLoad', { id });
        if (loaded) {
          const cursorPath = loaded.entry?.cursorPath;
          // 先写入接力槽：即使设置页里的 loadSgf 失败/面板尚未挂载，工作台挂载时也会再取一次。
          try { localStorage.setItem(PENDING_SGF_KEY, JSON.stringify({ sgf: loaded.sgf, cursorPath })); } catch { /* 容量不足时仍走 RPC */ }
          const result = await call<{ snapshot: { line: Array<{ id: string }>; currentId: string; moveNumber: number } }>('loadSgf', { sgf: loaded.sgf, ...(cursorPath ? { cursorPath } : {}) });
          if (result && !cursorPath && result.snapshot.line.length > 1) {
            const fallback = result.snapshot.line[result.snapshot.line.length - 1]!.id;
            await call('navigate', { nodeId: fallback });
          }
          diag('library-load', { ok: !!result, cursor: cursorPath ? 'path' : 'end', targetMove: loaded.entry?.cursorMoveNumber ?? null, actualMove: result?.snapshot?.moveNumber ?? null, bytes: loaded.sgf.length });
          openWorkbench();
        }
      } finally { setBusy(''); }
    };

    const removeEntry = async (id: string): Promise<void> => {
      setBusy(`del:${id}`);
      try { await call('libraryDelete', { id }); setEntries((list) => list.filter((e) => e.id !== id)); }
      finally { setBusy(''); }
    };

    const card = { background: 'var(--dsw-alias-bg-layer-2, #13293d)', border: '1px solid var(--dsw-alias-border-l1, #2b4b63)', borderRadius: 10, padding: '12px 14px', marginBottom: 12 } as const;
    const btn = { minHeight: 38, padding: '0 12px', borderRadius: 7, border: '1px solid var(--dsw-alias-border-l1, #2b4b63)', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 13 } as const;
    const primary = { ...btn, borderColor: '#e8c479', color: '#e8c479', fontWeight: 600 } as const;
    const deployLabel: Record<string, string> = {
      NOT_INSTALLED: '未安装', INSTALLING: '安装中', INSTALLED: '已安装', REPAIR_REQUIRED: '需要修复', FAILED: '安装失败',
    };
    const deployColor: Record<string, string> = {
      NOT_INSTALLED: '#9aa4b2', INSTALLING: '#d4a017', INSTALLED: '#22a06b', REPAIR_REQUIRED: '#d4a017', FAILED: '#dc3b30',
    };

    return h('div', { style: { padding: '14px 14px 24px', minHeight: 320, borderRadius: 12, background: '#0f172a', color: '#e6edf3', fontSize: 14 } },
      h('h3', { style: { margin: '0 0 4px' } }, '棋魂 GoSoul'),
      h('p', { style: { margin: '0 0 14px', opacity: 0.6, fontSize: 12 } }, '引擎、交互界面与棋谱库'),
      error ? h('div', { style: { ...card, borderColor: '#dc3b30', color: '#ffb4a8' } }, error) : null,

      h('section', { style: card },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 } },
          h('strong', null, 'KataGo 连接'),
          h('i', { style: { width: 9, height: 9, borderRadius: 5, background: engine?.state === 'ready' ? '#22a06b' : engine?.state === 'failed' ? '#dc3b30' : '#9aa4b2' } }),
          h('span', { style: { fontSize: 12, opacity: 0.7 } }, engine ? (engine.state === 'ready' ? '已连接' : engine.state === 'failed' ? '启动失败' : engine.state) : '未连接')),
        h('div', { style: { fontSize: 12, opacity: 0.65, lineHeight: 1.7 } },
          h('div', null, `版本：${engine?.version ?? '未知'} · 模型：${engine?.model ?? '未知'} · 后端：${engine?.backend ?? '未知'}`),
          engine?.error ? h('div', { style: { color: '#ffb4a8' } }, engine.error) : null),
        h('div', { style: { display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' } },
          h('button', { type: 'button', style: primary, onClick: () => void refresh() }, '刷新状态'),
          h('button', { type: 'button', style: btn, onClick: openWorkbench }, '打开交互界面'))),

      h('section', { style: card },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 } },
          h('strong', null, '引擎部署'),
          h('span', { style: { fontSize: 12, color: deployColor[deploy?.status ?? 'NOT_INSTALLED'] ?? '#9aa4b2' } }, deployLabel[deploy?.status ?? 'NOT_INSTALLED'] ?? deploy?.status ?? '未检查')),
        h('div', { style: { fontSize: 12, opacity: 0.65, lineHeight: 1.7 } },
          h('div', null, deploy?.message ?? '尚未检查'),
          deploy?.version ? h('div', null, `版本：${deploy.version}`) : null,
          deploy?.installDir ? h('div', { style: { wordBreak: 'break-all' } }, `目录：${deploy.installDir}`) : null,
          deploy?.error ? h('div', { style: { color: '#ffb4a8' } }, deploy.error) : null),
        h('div', { style: { display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' } },
          h('button', { type: 'button', style: primary, disabled: busy === 'install' || deploy?.status === 'INSTALLED' || deploy?.status === 'INSTALLING', onClick: () => void install() },
            busy === 'install' ? '正在安装…' : deploy?.status === 'REPAIR_REQUIRED' ? '修复引擎' : deploy?.status === 'INSTALLED' ? '已安装' : '一键安装引擎'),
          h('button', { type: 'button', style: btn, onClick: () => void refresh() }, '检查更新 / 重新检测'))),

      h('section', { style: card },
        h('strong', null, '交互界面模式'),
        h('div', { style: { display: 'flex', gap: 8, marginTop: 10 } },
          h('button', { type: 'button', style: mode === 'mobile' ? primary : btn, onClick: () => setMode('mobile') }, '移动端'),
          h('button', { type: 'button', style: mode === 'desktop' ? primary : btn, onClick: () => setMode('desktop') }, '电脑端')),
        h('p', { style: { fontSize: 11, opacity: 0.55, margin: '8px 0 0' } }, '切换后打开「棋魂」工作台生效；电脑端会加宽布局。')),

      h('section', { style: card },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
          h('strong', null, '棋谱库'),
          h('span', { style: { fontSize: 12, opacity: 0.6 } }, `${entries.length} 局`),
          h('span', { style: { flex: 1 } }),
          h('button', { type: 'button', style: btn, onClick: () => void refresh() }, '刷新')),
        entries.length === 0
          ? h('p', { style: { fontSize: 12, opacity: 0.55, margin: '10px 0 0' } }, '还没有保存的棋谱。在棋魂工作台点「保存棋谱」即可入库。')
          : h('div', { style: { marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 } },
            ...entries.map((e) => h('div', { key: e.id, style: { display: 'flex', alignItems: 'center', gap: 8, padding: '7px 8px', border: '1px solid var(--dsw-alias-border-l1, #2b4b63)', borderRadius: 7 } },
              h('div', { style: { flex: 1, minWidth: 0 } },
                h('div', { style: { fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, e.name),
                h('div', { style: { fontSize: 11, opacity: 0.55 } }, `${e.source} · ${e.moveCount} 手 · ${e.black || '黑'} vs ${e.white || '白'}`)),
              h('button', { type: 'button', style: btn, disabled: busy === `load:${e.id}`, onClick: () => void loadEntry(e.id) }, '打开'),
              h('button', { type: 'button', style: btn, disabled: busy === `del:${e.id}`, onClick: () => void removeEntry(e.id) }, '删除'))))));
  }

  return function SettingsPageSafe(owner?: { close?: () => void }): any { return h(Boundary, null, h(SettingsPage as any, { close: owner?.close })); };
}
