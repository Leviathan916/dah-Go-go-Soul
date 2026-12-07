/**
 * GoSoul UI 入口：侧栏「棋魂」行 + 主面板最小工作台。
 *
 * 入口按 DSH 稳定模式：main 面板 + sidebar.panellist（图标 + 文字 label），
 * 与「插件市场 / 记忆系统 / 角色卡库」同一套 API；不替换侧栏本体。
 */
import { createHttpTransport } from '@gosoul/dsh-adapter';
import { RemoteGame, renderBoardSvg, type BoardViewState } from '@gosoul/board-ui';
import type { GameSnapshot } from '@gosoul/core';

declare global {
  interface Window {
    __ModuleLoader__: { load(mod: { id: string; factory: (require: (id: string) => unknown) => unknown }): void };
  }
}

const PANEL_ID = 'gosoul';
const API = '/api/gosoul/rpc';
const DIAG = '/api/go-katago/diag';

function diag(stage: string, detail: unknown = ''): void {
  try {
    void fetch(DIAG, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        stage: `ui:${stage}`,
        detail: typeof detail === 'string' ? detail : JSON.stringify(detail),
        ua: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 100) : '',
      }),
    }).catch(() => { /* 诊断失败不影响界面 */ });
  } catch { /* 忽略 */ }
}

if (typeof window !== 'undefined' && window.__ModuleLoader__) {
  window.__ModuleLoader__.load({
    id: 'dsh-gosoul-ui',
    factory(require) {
      const React = require('react') as typeof import('react');
      const h = React.createElement;

      function SidebarIcon(props: { size?: number }) {
        const s = Math.max(14, props.size || 18);
        return h('svg', {
          width: s, height: s, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true,
        },
        h('rect', { x: 2.5, y: 2.5, width: 19, height: 19, rx: 5, stroke: 'currentColor', strokeWidth: 1.1, opacity: 0.55 }),
        h('path', { d: 'M7 7.5H17M7 12H17M7 16.5H17M7.5 7V17M12 7V17M16.5 7V17', stroke: 'currentColor', strokeWidth: 0.55, opacity: 0.5, strokeLinecap: 'round' }),
        h('circle', { cx: 15.2, cy: 8.4, r: 2.3, fill: 'currentColor' }),
        h('circle', { cx: 9.2, cy: 14.8, r: 2.3, fill: 'none', stroke: 'currentColor', strokeWidth: 1.1 }),
        h('path', { d: 'M17.6 15.2c1.2 0 1.9-.9 2.3-1.8', stroke: '#7fd3ff', strokeWidth: 1, strokeLinecap: 'round' }),
        h('circle', { cx: 20.1, cy: 13.2, r: 0.8, fill: '#bfefff' }));
      }

      function boardState(snap: GameSnapshot): BoardViewState {
        return {
          size: snap.size, board: snap.board, moveOrder: snap.moveOrder, lastMove: snap.lastMove,
          koPoint: snap.koPoint, nextPlayer: snap.nextPlayer, markers: snap.markers,
          candidates: [], candidatesToPlay: snap.nextPlayer, showMoveNumbers: 'last', lastN: 8,
          showCoords: true, perspective: 'black', interactive: false, uid: 'gosoul-main-board',
        };
      }

      function Workbench(props: { onClose: () => void }) {
        const [snap, setSnap] = React.useState<GameSnapshot | null>(null);
        const [error, setError] = React.useState('');
        const gameRef = React.useRef<RemoteGame | null>(null);

        React.useEffect(() => {
          let disposed = false;
          let unsubscribe: (() => void) | undefined;
          const transport = createHttpTransport({ endpoint: API, pollMs: 200 });
          let reqSeq = 0;
          const rpc = {
            async call<T>(type: string, payload?: unknown): Promise<T> {
              const requestId = `ui-${Date.now().toString(36)}-${++reqSeq}`;
              const response = await transport.call({ requestId, type, payload });
              if (!response.ok) throw new Error(response.error?.message ?? 'RPC 失败');
              return response.payload as T;
            },
            subscribe: transport.subscribe,
          };
          diag('panel-open');
          RemoteGame.connect(rpc, { onError: (e) => diag('rpc-error', String(e)) })
            .then((game) => {
              if (disposed) { game.dispose(); return; }
              gameRef.current = game;
              setSnap(game.getSnapshot());
              unsubscribe = game.subscribe(() => setSnap(game.getSnapshot()));
              diag('panel-sync-ok');
            })
            .catch((e: unknown) => {
              setError(e instanceof Error ? e.message : String(e));
              diag('panel-sync-fail', error);
            });
          return () => {
            disposed = true;
            unsubscribe?.();
            gameRef.current?.dispose();
            gameRef.current = null;
            transport.close?.();
          };
        }, []);

        const navigate = (kind: 'prev' | 'next' | 'start' | 'end'): void => {
          const game = gameRef.current;
          if (!game) return;
          if (kind === 'prev') game.prev();
          else if (kind === 'next') game.next();
          else if (kind === 'start') game.goToStart();
          else game.goToEnd();
        };

        const moves = snap ? snap.line.length : 0;
        const turn = snap?.nextPlayer === 'W' ? '白' : '黑';

        return h('div', {
          className: 'gosoul-main',
          style: {
            height: '100%', overflow: 'auto', boxSizing: 'border-box',
            padding: '14px 14px 28px', background: 'var(--dsw-alias-bg-layer-1, #0d141c)',
            color: 'var(--dsw-alias-label-primary, #e6edf3)',
            fontFamily: 'var(--dsw-font-family, system-ui, sans-serif)',
          },
        },
        h('style', null, '.gosoul-main .gosoul-board svg{width:100%;height:auto;display:block;border-radius:6px}.gosoul-main .gb-wood{fill:#dcb35c}.gosoul-main .gb-grid{stroke:#6b4f1d;stroke-width:1;fill:none}.gosoul-main .gb-star{fill:#6b4f1d}.gosoul-main .gb-coords text{font:11px system-ui,sans-serif;fill:#6b4f1d;text-anchor:middle;dominant-baseline:central}.gosoul-main .gb-stone{filter:drop-shadow(0 1px 1.3px rgba(0,0,0,.45))}.gosoul-main .gb-w{stroke:#9aa0aa;stroke-width:.6}.gosoul-main .gb-num{font:600 13px system-ui,sans-serif;text-anchor:middle;dominant-baseline:central;pointer-events:none}.gosoul-main .gb-num.on-b{fill:#fff}.gosoul-main .gb-num.on-w{fill:#111}.gosoul-main .gb-last{fill:none;stroke-width:2;pointer-events:none}.gosoul-main .gb-last.on-b{stroke:#fff}.gosoul-main .gb-last.on-w{stroke:#111}.gosoul-main .gb-ko{fill:none;stroke:#d23b2f;stroke-width:2;pointer-events:none}.gosoul-main .gb-mk{fill:none;stroke-width:2;pointer-events:none;stroke-linecap:round}.gosoul-main .gb-mk.on-b{stroke:#fff}.gosoul-main .gb-mk.on-w,.gosoul-main .gb-mk.on-empty{stroke:#111}'),
        h('div', { style: { maxWidth: 760, margin: '0 auto' } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 } },
            h('span', { style: { width: 28, height: 28, display: 'inline-flex', color: '#e8c479' } }, h(SidebarIcon, { size: 28 })),
            h('div', { style: { display: 'flex', flexDirection: 'column', lineHeight: 1.15 } },
              h('strong', { style: { fontSize: 16, letterSpacing: '.04em' } }, '棋魂'),
              h('span', { style: { fontSize: 11, opacity: 0.6 } }, 'GoSoul')),
            h('span', { style: { flex: 1 } }),
            h('button', {
              type: 'button', onClick: props.onClose, 'aria-label': '关闭棋魂工作台',
              style: { width: 32, height: 32, borderRadius: 16, border: '1px solid var(--dsw-alias-border-l1, #2b4b63)', background: 'transparent', color: 'inherit', cursor: 'pointer' },
            }, '×')),
          error
            ? h('div', { style: { padding: '10px 12px', borderRadius: 8, background: 'rgba(224,93,93,.12)', color: '#ffb4a8', fontSize: 13 } }, `连接宿主失败：${error}`)
            : snap
              ? h('div', null,
                h('div', {
                  className: 'gosoul-board',
                  style: { width: '100%', maxWidth: 600, margin: '0 auto', aspectRatio: '1 / 1', background: '#d8b46a', borderRadius: 8, padding: 6, boxSizing: 'border-box' },
                  dangerouslySetInnerHTML: { __html: renderBoardSvg(boardState(snap)) },
                }),
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap' } },
                  h('button', { type: 'button', onClick: () => navigate('start'), style: buttonStyle }, '⏮'),
                  h('button', { type: 'button', onClick: () => navigate('prev'), style: buttonStyle }, '上一手'),
                  h('button', { type: 'button', onClick: () => navigate('next'), style: buttonStyle }, '下一手'),
                  h('button', { type: 'button', onClick: () => navigate('end'), style: buttonStyle }, '⏭'),
                  h('span', { style: { flex: 1 } }),
                  h('span', { style: { fontSize: 12, opacity: 0.72 } }, `${moves} 手 · ${turn}方`)),
                h('p', { style: { margin: '10px 2px 0', fontSize: 12, opacity: 0.55, lineHeight: 1.55 } },
                  '最小工作台：已接通真实棋局。分析、复盘与变化树在后续里程碑接入。'))
              : h('div', { style: { padding: 24, opacity: 0.6, fontSize: 13 } }, '正在连接棋局…')));
      }

      const buttonStyle = {
        minWidth: 44, minHeight: 44, padding: '0 12px', borderRadius: 8,
        border: '1px solid var(--dsw-alias-border-l1, #2b4b63)', background: 'var(--dsw-alias-bg-layer-2, #13293d)',
        color: 'inherit', cursor: 'pointer', fontSize: 13,
      } as const;

      return {
        inject: ['slots', 'layout'],
        apply(ctx: any): void {
          diag('apply', { hasSlots: !!ctx?.slots });
          const close = (): void => {
            try { ctx.layout?.selectPanel?.(null); } catch { /* 由侧栏「对话」关闭 */ }
          };
          try {
            ctx.slots.inject('main', () => {
              const mainDispose = ctx.slots.register({ name: 'main', key: PANEL_ID }, () => h(Workbench, { onClose: close }));
              diag('register-ok', { key: 'main', id: PANEL_ID });
              return () => { diag('dispose-main'); mainDispose(); };
            });
            ctx.slots.inject('sidebar.panellist', () => {
              const rowDispose = ctx.slots.register(
                { name: 'sidebar.panellist', id: PANEL_ID, order: 29, label: () => '棋魂' },
                (props: { size?: number }) => h(SidebarIcon, { size: props?.size }),
              );
              diag('register-ok', { key: 'sidebar.panellist', id: PANEL_ID });
              return () => { diag('dispose-row'); rowDispose(); };
            });
            diag('done');
          } catch (error) {
            diag('apply-fail', { error: error instanceof Error ? error.message : String(error) });
          }
        },
      };
    },
  });
}

export {};
