/**
 * GoSoul UI：侧栏「棋魂」行 + 移动端优先/桌面端双栏工作台。
 *
 * 入口沿用 DSH 稳定模式：main 面板 + sidebar.panellist（图标 + label）。
 * 面板只通过 /api/gosoul/rpc 访问宿主持有的棋局/引擎，不直接碰 Node。
 * 只消费 EvaluationReport / ReviewUiReportPayload，不在 UI 复制算法。
 */
import { createHttpTransport } from '@gosoul/dsh-adapter';
import {
  MODES, MODE_BEHAVIOR, MODE_LABELS, RULES_OPTIONS, RANK_COLORS, RemoteGame, classifyPlayedMove, parseKomi, renderBoardSvg,
  type MoveQuality,
  type BoardViewState, type EngineStatusView, type Mode,
} from '@gosoul/board-ui';
import type { Evaluation, GameSnapshot, Point } from '@gosoul/core';
import type { GamePhase, ReviewUiReportPayload } from '@gosoul/evaluator';
import { createSettingsPage } from './settings';
import { ReviewReportPanel } from './review-report-panel';

declare global {
  interface Window {
    __ModuleLoader__: { load(mod: { id: string; factory: (require: (id: string) => unknown) => unknown }): void };
  }
}

const PANEL_ID = 'gosoul';
const API = '/api/gosoul/rpc';
const DIAG = '/api/go-katago/diag';

interface UiRpc {
  call<T>(type: string, payload?: unknown): Promise<T>;
  subscribe(listener: (event: { seq: number; type: string; payload: unknown; analysisRevision: number }) => void): () => void;
}

interface EvaluationEvent { nodeId: string; analysisRevision: number; evaluation: Evaluation }
interface ReviewProgressEvent { requestId?: string; phase?: string; done?: number; total?: number }
interface ReviewReportRpcResult {
  report: ReviewUiReportPayload['report'];
  payload: ReviewUiReportPayload;
  analysisRevision: number;
  requestId: string;
}
interface LibraryEntryItem {
  id: string;
  name: string;
  source: string;
  createdAt: string;
  moveCount: number;
  mainlineCount?: number;
  black: string;
  white: string;
}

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

if (typeof window !== 'undefined') {
  window.addEventListener('error', (event) => diag('window-error', String(event.message || event.error || '')));
  window.addEventListener('unhandledrejection', (event) => diag('unhandled-rejection', String(event.reason || '')));
}

if (typeof window !== 'undefined' && window.__ModuleLoader__) {
  window.__ModuleLoader__.load({
    id: 'dsh-gosoul-ui',
    factory(require) {
      const React = require('react') as typeof import('react');
      const h = React.createElement;

      function SidebarIcon(props: { size?: number }) {
        const s = Math.max(14, props.size || 18);
        return h('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
          h('rect', { x: 2.5, y: 2.5, width: 19, height: 19, rx: 5, stroke: 'currentColor', strokeWidth: 1.1, opacity: 0.55 }),
          h('path', { d: 'M7 7.5H17M7 12H17M7 16.5H17M7.5 7V17M12 7V17M16.5 7V17', stroke: 'currentColor', strokeWidth: 0.55, opacity: 0.5, strokeLinecap: 'round' }),
          h('circle', { cx: 15.2, cy: 8.4, r: 2.3, fill: 'currentColor' }),
          h('circle', { cx: 9.2, cy: 14.8, r: 2.3, fill: 'none', stroke: 'currentColor', strokeWidth: 1.1 }),
          h('path', { d: 'M17.6 15.2c1.2 0 1.9-.9 2.3-1.8', stroke: '#7fd3ff', strokeWidth: 1, strokeLinecap: 'round' }),
          h('circle', { cx: 20.1, cy: 13.2, r: 0.8, fill: '#bfefff' }));
      }

      function boardState(snap: GameSnapshot, mode: Mode, evaluation: Evaluation | undefined, uid: string, quality?: MoveQuality, showPv?: boolean): BoardViewState {
        const behavior = MODE_BEHAVIOR[mode];
        const candidates = behavior.showCandidates && evaluation ? evaluation.candidates.slice(0, 8) : [];
        return {
          size: snap.size, board: snap.board, moveOrder: snap.moveOrder, lastMove: snap.lastMove,
          koPoint: snap.koPoint, nextPlayer: snap.nextPlayer, markers: snap.markers,
          candidates, candidatesToPlay: evaluation?.toPlay ?? snap.nextPlayer,
          ...(behavior.showCandidates && evaluation?.ownership ? { ownership: evaluation.ownership } : {}),
          showMoveNumbers: behavior.defaultMoveNumbers, lastN: 8, showCoords: true,
          perspective: 'black', interactive: behavior.allowPlay && snap.trusted, uid,
          ...(quality && quality.kind !== 'best' ? { qualityColor: quality.color } : {}),
          ...(showPv && evaluation ? { pvIndex: 0 } : {}),
        };
      }

      const ENGINE_LABEL: Record<EngineStatusView['state'], string> = {
        stopped: '未连接', starting: '正在启动', ready: '已连接', restarting: '正在重启', stopping: '正在停止', failed: '启动失败',
      };
      const ENGINE_TONE: Record<EngineStatusView['state'], string> = {
        stopped: '#9aa4b2', starting: '#d4a017', ready: '#22a06b', restarting: '#d4a017', stopping: '#9aa4b2', failed: '#dc3b30',
      };
      const fmtPct = (v: number): string => `${(v * 100).toFixed(1)}%`;
      const fmtLead = (v: number): string => `${v >= 0 ? '黑' : '白'}+${Math.abs(v).toFixed(1)}`;

      function boardHtmlForUi(state: BoardViewState): string {
        return renderBoardSvg(state).replace(/<rect class="gb-wood"[^>]*\/>/, '');
      }

      const glassCard = {
        background: 'rgba(15, 23, 42, 0.72)',
        backdropFilter: 'blur(12px)',
        border: '1px solid rgba(148, 163, 184, 0.22)',
        borderRadius: 10,
        padding: 10,
      } as const;

      const miniButton = {
        minWidth: 42, minHeight: 40, padding: '0 10px', borderRadius: 8,
        border: '1px solid rgba(148, 163, 184, 0.28)',
        background: 'rgba(15, 23, 42, 0.68)',
        color: 'inherit', cursor: 'pointer', fontSize: 13,
      } as const;

      const primaryButton = {
        ...miniButton,
        borderColor: '#e8c479',
        background: 'rgba(232, 196, 121, 0.16)',
        color: '#e8c479',
        fontWeight: 600,
      } as const;

      function tabButton(id: 'analysis' | 'report' | 'settings', label: string, current: string, set: (v: 'analysis' | 'report' | 'settings') => void) {
        return h('button', {
          type: 'button', onClick: () => set(id),
          style: {
            flex: 1, minHeight: 42, padding: '0 10px', border: 0, background: 'transparent',
            color: current === id ? '#e8c479' : 'inherit',
            borderBottom: current === id ? '2px solid #e8c479' : '2px solid transparent',
            cursor: 'pointer', fontSize: 13, fontWeight: current === id ? 600 : 400,
          },
        }, label);
      }

      function Workbench(props: { onClose: () => void }) {
        const [snap, setSnap] = React.useState<GameSnapshot | null>(null);
        const [evaluation, setEvaluation] = React.useState<Evaluation | null>(null);
        const [analysisRevision, setAnalysisRevision] = React.useState(0);
        const [evalRevision, setEvalRevision] = React.useState<number | null>(null);
        const [engine, setEngine] = React.useState<EngineStatusView | undefined>();
        const [mode, setMode] = React.useState<Mode>('review');
        const [tab, setTab] = React.useState<'analysis' | 'report' | 'settings'>('analysis');
        const [auto, setAuto] = React.useState(true);
        const [error, setError] = React.useState('');
        const [message, setMessage] = React.useState('');
        const [komiDraft, setKomiDraft] = React.useState('7.5');
        const [rulesDraft, setRulesDraft] = React.useState('chinese');
        const [dirty, setDirty] = React.useState(false);
        const [showPv, setShowPv] = React.useState(false);

        // 复盘报告状态（只消费 reviewReport RPC）
        const [reportResult, setReportResult] = React.useState<ReviewReportRpcResult | null>(null);
        const [reportLoading, setReportLoading] = React.useState(false);
        const [reportProgress, setReportProgress] = React.useState('');
        const [reportError, setReportError] = React.useState('');
        const [reportPhase, setReportPhase] = React.useState<GamePhase>('all');
        const reportReqIdRef = React.useRef<string | null>(null);

        // 棋谱库快捷列表
        const [libEntries, setLibEntries] = React.useState<LibraryEntryItem[]>([]);
        const [libBusy, setLibBusy] = React.useState('');

        // 视口宽度与桌面/移动偏好
        const [uiMode, setUiMode] = React.useState<'mobile' | 'desktop'>(() => {
          try { return localStorage.getItem('gosoul.uiMode') === 'desktop' ? 'desktop' : 'mobile'; } catch { return 'mobile'; }
        });
        const [wideViewport, setWideViewport] = React.useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 900 : false));

        const gameRef = React.useRef<RemoteGame | null>(null);
        const fileRef = React.useRef<HTMLInputElement | null>(null);
        const rpcRef = React.useRef<UiRpc | null>(null);
        const requestedRef = React.useRef('');
        const dirtyRef = React.useRef(false);
        dirtyRef.current = dirty;

        React.useEffect(() => {
          const onResize = (): void => setWideViewport(window.innerWidth >= 900);
          const onMode = (event: Event): void => {
            const next = (event as CustomEvent<string>).detail;
            setUiMode(next === 'desktop' ? 'desktop' : 'mobile');
          };
          window.addEventListener('resize', onResize);
          window.addEventListener('gosoul-ui-mode', onMode);
          return () => {
            window.removeEventListener('resize', onResize);
            window.removeEventListener('gosoul-ui-mode', onMode);
          };
        }, []);

        React.useEffect(() => {
          let disposed = false;
          let offSnapshot: (() => void) | undefined;
          const transport = createHttpTransport({ endpoint: API, pollMs: 220 });
          let seq = 0;
          const rpc: UiRpc = {
            async call<T>(type: string, payload?: unknown): Promise<T> {
              const requestId = `ui-${Date.now().toString(36)}-${++seq}`;
              const response = await transport.call({ requestId, type, payload });
              if (!response.ok) throw new Error(response.error?.message ?? `RPC ${type} 失败`);
              return response.payload as T;
            },
            subscribe: transport.subscribe,
          };
          rpcRef.current = rpc;
          const offEvents = rpc.subscribe((event) => {
            if (event.type === 'engineStatus') setEngine(event.payload as EngineStatusView);
            else if (event.type === 'evaluation') {
              const ev = event.payload as EvaluationEvent;
              const game = gameRef.current;
              if (game && ev.nodeId === game.getSnapshot().currentId) {
                setEvaluation(ev.evaluation);
                setEvalRevision(ev.analysisRevision);
              }
            } else if (event.type === 'reviewProgress') {
              const p = event.payload as ReviewProgressEvent;
              const phaseName = p.phase === 'supplement' ? '定向补算' : p.phase === 'done' ? '完成' : '扫描评估';
              setReportProgress(`${phaseName}${typeof p.done === 'number' && typeof p.total === 'number' ? ` ${p.done}/${p.total}` : ''}`);
            }
          });
          diag('panel-open');
          RemoteGame.connect(rpc, { onError: (e) => diag('rpc-error', String(e)) })
            .then((game) => {
              if (disposed) { game.dispose(); return; }
              gameRef.current = game;
              const s = game.getSnapshot();
              setSnap(s);
              setAnalysisRevision(game.analysisRevision);
              setEvaluation(s.evaluation ?? null);
              setKomiDraft(String(s.info.komi));
              setRulesDraft(s.info.rules);
              offSnapshot = game.subscribe(() => {
                const next = game.getSnapshot();
                setSnap(next);
                setAnalysisRevision(game.analysisRevision);
                setEvaluation(next.evaluation ?? null);
                if (!dirtyRef.current) {
                  setKomiDraft(String(next.info.komi));
                  setRulesDraft(next.info.rules);
                }
              });
              void rpc.call<EngineStatusView>('engineStatus').then(setEngine).catch(() => {});
              void rpc.call<{ entries: LibraryEntryItem[] }>('libraryList').then((r) => setLibEntries(r.entries)).catch(() => {});
              diag('panel-sync-ok');
              try {
                if (localStorage.getItem('gosoul.pendingSgf')) {
                  localStorage.removeItem('gosoul.pendingSgf');
                  diag('pending-discarded');
                }
              } catch { /* 忽略 */ }
            })
            .catch((e: unknown) => {
              const text = e instanceof Error ? e.message : String(e);
              setError(text);
              diag('panel-sync-fail', text);
            });
          return () => {
            disposed = true;
            offEvents();
            offSnapshot?.();
            gameRef.current?.dispose();
            gameRef.current = null;
            rpcRef.current = null;
            transport.close?.();
          };
        }, []);

        React.useEffect(() => {
          if (!snap || !auto || mode === 'kifu') return;
          if (!engine || engine.state !== 'ready') return;
          const key = `${snap.currentId}:${analysisRevision}:${mode}`;
          if (requestedRef.current === key) return;
          const timer = setTimeout(() => {
            if (!rpcRef.current) return;
            requestedRef.current = key;
            void rpcRef.current.call('requestAnalysis', { nodeId: snap.currentId, reason: 'navigate', mode })
              .catch((e: Error) => setMessage(`分析请求失败：${e.message}`));
          }, 180);
          return () => clearTimeout(timer);
        }, [snap?.currentId, analysisRevision, auto, mode, engine?.state]);

        const call = async <T,>(type: string, payload?: unknown): Promise<T | undefined> => {
          try {
            setMessage('');
            return await rpcRef.current!.call<T>(type, payload);
          } catch (e) {
            setMessage(e instanceof Error ? e.message : String(e));
            return undefined;
          }
        };

        const navigate = (kind: 'prev' | 'next' | 'start' | 'end'): void => {
          const game = gameRef.current;
          if (!game) return;
          if (kind === 'prev') game.prev();
          else if (kind === 'next') game.next();
          else if (kind === 'start') game.goToStart();
          else game.goToEnd();
        };

        const jumpToTurn = (turn: number): void => {
          const game = gameRef.current;
          if (!game || !snap) return;
          const entry = snap.line[turn];
          if (entry) {
            game.selectNode(entry.id);
            setMessage(`已跳转到第 ${turn} 手`);
          }
        };

        const playAt = (event: React.MouseEvent<HTMLDivElement>): void => {
          if (!snap || !MODE_BEHAVIOR[mode].allowPlay) return;
          const target = (event.target as Element).closest?.('[data-x]') as HTMLElement | null;
          if (!target) return;
          const point: Point = { x: Number(target.dataset.x), y: Number(target.dataset.y) };
          gameRef.current?.play(point);
        };

        const analyzeNow = (): void => {
          if (!snap) return;
          void call('requestAnalysis', { nodeId: snap.currentId, reason: 'manual', mode }).then(() => {
            requestedRef.current = `${snap.currentId}:${analysisRevision}:${mode}`;
          });
        };

        const generateReport = async (): Promise<void> => {
          if (!snap || !rpcRef.current || reportLoading) return;
          setReportLoading(true);
          setReportError('');
          setReportProgress('准备生成…');
          try {
            const res = await rpcRef.current.call<ReviewReportRpcResult>('reviewReport', { targetNodeId: snap.currentId });
            reportReqIdRef.current = res.requestId;
            setReportResult(res);
            setReportProgress('已生成');
          } catch (e) {
            setReportError(e instanceof Error ? e.message : String(e));
            setReportProgress('');
          } finally {
            setReportLoading(false);
          }
        };

        const cancelReport = async (): Promise<void> => {
          if (!rpcRef.current) return;
          try {
            await rpcRef.current.call('cancelReviewReport', reportReqIdRef.current ? { targetRequestId: reportReqIdRef.current } : {});
            setReportProgress('已取消');
          } catch (e) {
            setReportError(e instanceof Error ? e.message : String(e));
          }
        };

        const engineAction = (action: 'engineStart' | 'engineStop' | 'engineRestart'): void => {
          void call(action).then((status) => { if (status) setEngine(status as EngineStatusView); });
        };

        const newGame = async (): Promise<void> => {
          if (!snap) return;
          if (typeof window !== 'undefined' && !window.confirm('新建空棋局会清空当前变化树，确定？')) return;
          const blank = `(;GM[1]FF[4]CA[UTF-8]AP[dsh-go:0.1]SZ[19]KM[${snap.info.komi}]RU[${snap.info.rules}])`;
          const result = await call('loadSgf', { sgf: blank });
          if (result) { requestedRef.current = ''; setReportResult(null); setMessage('已新建空棋局'); }
        };

        const importSgf = async (file: File): Promise<void> => {
          if (file.size > 5 * 1024 * 1024) { setMessage('SGF 超过 5MB'); return; }
          try {
            const text = await file.text();
            const result = await call('loadSgf', { sgf: text, mode: 'lenient' });
            if (result) { requestedRef.current = ''; setReportResult(null); setMessage(`已导入 ${file.name}`); }
          } catch (e) { setMessage(`导入失败：${e instanceof Error ? e.message : String(e)}`); }
        };

        const exportSgfFile = async (): Promise<void> => {
          const exported = await call<{ sgf: string }>('exportSgf');
          if (!exported?.sgf) return;
          const base = `${snap?.info.playerBlack || '黑'}-${snap?.info.playerWhite || '白'}-${new Date().toISOString().slice(0, 10)}`;
          const name = `${base.replace(/[\\/:*?"<>|]/g, '_')}.sgf`;
          try {
            const blob = new Blob([exported.sgf], { type: 'application/x-go-sgf;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url; a.download = name; a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            setMessage(`已导出 ${name}`);
          } catch {
            try { await navigator.clipboard.writeText(exported.sgf); setMessage('下载不可用，SGF 已复制到剪贴板'); }
            catch { setMessage('导出失败'); }
          }
        };

        const refreshLibrary = async (): Promise<void> => {
          const res = await call<{ entries: LibraryEntryItem[] }>('libraryList');
          if (res) setLibEntries(res.entries);
        };

        const saveToLibrary = async (): Promise<void> => {
          if (!snap || !rpcRef.current) return;
          const exported = await call<{ sgf: string }>('exportSgf');
          if (!exported?.sgf) return;
          const name = `${snap.info.playerBlack || '黑'} vs ${snap.info.playerWhite || '白'}`;
          const byId = new Map(snap.line.map((entry) => [entry.id, entry]));
          const cursorPath = snap.path.slice(1).map((id) => byId.get(id)?.move).filter((move): move is NonNullable<typeof move> => !!move)
            .map((move) => ({ color: move.color, point: move.point }));
          const entry = await call<{ id: string }>('librarySave', { name, sgf: exported.sgf, source: mode === 'kifu' ? 'study' : 'review', cursorNodeId: snap.currentId, cursorPath, cursorMoveNumber: snap.path.length - 1 });
          if (entry) { setMessage('已保存到棋谱库'); void refreshLibrary(); }
        };

        const openFromLibrary = async (id: string, title: string): Promise<void> => {
          setLibBusy(id);
          setMessage(`正在打开「${title}」…`);
          const res = await call('libraryOpen', { id, restore: 'start' });
          setLibBusy('');
          if (res) {
            requestedRef.current = '';
            setReportResult(null);
            setMessage(`已打开「${title}」（第 0 手主干）`);
            setTab('analysis');
          }
        };

        const deleteFromLibrary = async (id: string, title: string): Promise<void> => {
          if (typeof window !== 'undefined' && !window.confirm(`确定删除棋谱「${title}」？`)) return;
          setLibBusy(id);
          const res = await call('libraryDelete', { id });
          setLibBusy('');
          if (res) { setMessage(`已删除「${title}」`); void refreshLibrary(); }
        };

        const applySettings = async (): Promise<void> => {
          const parsed = parseKomi(komiDraft);
          if (!parsed.ok) { setMessage(parsed.error); return; }
          if (!RULES_OPTIONS.some((r) => r.value === rulesDraft)) { setMessage('不支持的规则'); return; }
          const result = await call<{ info?: GameSnapshot['info'] }>('setInfo', { komi: parsed.value, rules: rulesDraft });
          if (result) {
            setDirty(false);
            setMessage('设置已应用');
            void call('requestAnalysis', { nodeId: snap?.currentId, reason: 'settings', mode });
          }
        };

        const switchUiMode = (next: 'mobile' | 'desktop'): void => {
          setUiMode(next);
          try {
            localStorage.setItem('gosoul.uiMode', next);
            window.dispatchEvent(new CustomEvent('gosoul-ui-mode', { detail: next }));
          } catch { /* 忽略 */ }
        };

        const stale = !!evaluation && (
          (evalRevision !== null && snap !== null && evalRevision !== analysisRevision) ||
          (snap !== null && (Math.abs(evaluation.metadata.komi - snap.info.komi) > 1e-9 || evaluation.metadata.rules !== snap.info.rules))
        );
        const showAi = mode !== 'kifu';
        const candidateList = showAi && evaluation ? evaluation.candidates.slice(0, 5) : [];
        const currentIndex = snap ? snap.line.findIndex((e) => e.id === snap.currentId) : -1;
        const currentEntry = snap && currentIndex >= 0 ? snap.line[currentIndex] : undefined;
        const parentEntry = snap && currentIndex > 0 ? snap.line[currentIndex - 1] : undefined;
        const quality = currentEntry?.move?.point
          ? classifyPlayedMove(parentEntry?.evaluation, currentEntry?.evaluation, currentEntry.move.color)
          : undefined;
        const turn = snap?.nextPlayer === 'W' ? '白' : '黑';
        const engineState = engine?.state ?? 'stopped';
        const isDesktopDual = uiMode === 'desktop' && wideViewport;
        const hasVariations = !!snap && snap.variations.length > 1;

        const renderAnalysis = (): any => {
          const parts: any[] = [
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
              h('button', { type: 'button', onClick: analyzeNow, style: primaryButton, disabled: engineState !== 'ready' }, '分析当前'),
              h('button', { type: 'button', onClick: () => setShowPv((v) => !v), style: miniButton, disabled: !evaluation }, showPv ? '收起正解' : '正解图'),
              mode === 'review' ? h('button', { type: 'button', onClick: () => { setMode('research'); setMessage('已进入研究模式：可在棋盘落子，主干保留'); }, style: miniButton }, '深入研究') : null,
              h('button', {
                type: 'button', onClick: () => { void call('cancelAnalysis'); }, style: miniButton,
                disabled: !(engine && engine.queue.pending + engine.queue.inFlight > 0),
              }, '取消'),
              h('label', { style: { fontSize: 12, opacity: 0.78, display: 'inline-flex', gap: 4, alignItems: 'center', marginLeft: 'auto' } },
                h('input', { type: 'checkbox', checked: auto, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setAuto(e.target.checked) }), '自动分析')),
          ];
          if (!showAi) {
            parts.push(h('div', { style: { ...glassCard, marginTop: 10, fontSize: 13, opacity: 0.78 } }, '打谱模式：AI 候选与胜率已隐藏，防止剧透。'));
          } else if (!evaluation) {
            parts.push(h('div', { style: { ...glassCard, marginTop: 10, fontSize: 13, opacity: 0.78 } },
              engineState === 'ready' ? '暂无当前局面评估，点击「分析当前」开始计算。' : '引擎未连接，请先在「设置」中启动 KataGo 引擎。'));
          } else {
            const rows: any[] = [];
            if (stale) rows.push(h('div', { style: { fontSize: 12, color: '#fde68a', marginBottom: 6 } }, '设置已更改，待重新分析；旧评估仅作参考'));
            rows.push(h('div', { style: { display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 14, alignItems: 'baseline' } },
              h('span', null, '黑胜率 ', h('b', null, fmtPct(evaluation.winrate))),
              h('span', null, '目差 ', h('b', null, fmtLead(evaluation.scoreLead))),
              h('span', { style: { fontSize: 12, opacity: 0.68 } }, `${evaluation.visits} visits · ${evaluation.isFinal ? '完成' : '搜索中'}`)));
            if (candidateList.length) {
              rows.push(h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 } },
                ...candidateList.map((c, i) => h('span', {
                  key: c.gtp, style: { padding: '5px 8px', borderRadius: 7, background: 'rgba(2, 6, 23, 0.45)', border: `1px solid ${RANK_COLORS[i] ?? '#7f8ea3'}`, color: RANK_COLORS[i] ?? 'inherit', fontSize: 12 },
                }, `${i === 0 ? '一选' : i === 1 ? '二选' : i === 2 ? '三选' : `${i + 1}选`} ${c.gtp} · ${fmtPct(c.winrate)} · ${fmtLead(c.scoreLead)}`))));
            }
            parts.push(h('div', { style: { ...glassCard, marginTop: 10 } }, ...rows));
          }
          return h('div', { style: { paddingTop: 10 } }, ...parts);
        };

        const renderSettings = (): any => h('div', { style: { paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 10 } },
          // 规则与贴目
          h('div', { style: { ...glassCard, display: 'flex', flexDirection: 'column', gap: 8 } },
            h('strong', { style: { fontSize: 13 } }, '棋局规则与贴目'),
            h('div', { style: { display: 'flex', gap: 6, alignItems: 'center' } },
              h('button', { type: 'button', style: miniButton, onClick: () => { setKomiDraft(String((Number(komiDraft) || 0) - 0.5)); setDirty(true); } }, '−0.5'),
              h('input', {
                value: komiDraft, inputMode: 'decimal',
                onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setKomiDraft(e.target.value); setDirty(true); },
                style: { width: 90, minHeight: 40, borderRadius: 7, border: '1px solid rgba(148,163,184,0.28)', background: 'rgba(2,6,23,0.4)', color: 'inherit', textAlign: 'center' },
              }),
              h('button', { type: 'button', style: miniButton, onClick: () => { setKomiDraft(String((Number(komiDraft) || 0) + 0.5)); setDirty(true); } }, '+0.5')),
            h('select', {
              value: rulesDraft,
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) => { setRulesDraft(e.target.value); setDirty(true); },
              style: { minHeight: 42, borderRadius: 7, border: '1px solid rgba(148,163,184,0.28)', background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 8px' },
            }, ...RULES_OPTIONS.map((r) => h('option', { key: r.value, value: r.value }, r.label))),
            h('div', { style: { display: 'flex', gap: 8 } },
              h('button', { type: 'button', onClick: () => void applySettings(), style: primaryButton, disabled: !dirty }, '应用设置'),
              h('button', { type: 'button', onClick: () => { if (snap) { setKomiDraft(String(snap.info.komi)); setRulesDraft(snap.info.rules); } setDirty(false); setMessage(''); }, style: miniButton }, '还原'))),

          // 引擎与布局模式
          h('div', { style: { ...glassCard, display: 'flex', flexDirection: 'column', gap: 8 } },
            h('strong', { style: { fontSize: 13 } }, 'KataGo 引擎与界面布局'),
            h('div', { style: { fontSize: 12, opacity: 0.78 } },
              `状态：${ENGINE_LABEL[engineState]}${engine?.version ? ` · v${engine.version}` : ''}${engine?.model ? ` · ${engine.model}` : ''}${engine?.backend ? ` (${engine.backend})` : ''}`),
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
              h('button', { type: 'button', style: miniButton, onClick: () => engineAction('engineStart'), disabled: engineState !== 'stopped' && engineState !== 'failed' }, '启动引擎'),
              h('button', { type: 'button', style: miniButton, onClick: () => engineAction('engineStop'), disabled: engineState !== 'ready' && engineState !== 'starting' }, '停止'),
              h('button', { type: 'button', style: miniButton, onClick: () => engineAction('engineRestart') }, '重启')),
            engine?.error ? h('div', { style: { fontSize: 12, color: '#ffb4a8' } }, engine.error) : null,
            h('div', { style: { display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 } },
              h('span', { style: { fontSize: 12, opacity: 0.75 } }, '界面布局：'),
              h('button', { type: 'button', style: uiMode === 'mobile' ? primaryButton : miniButton, onClick: () => switchUiMode('mobile') }, '移动单栏'),
              h('button', { type: 'button', style: uiMode === 'desktop' ? primaryButton : miniButton, onClick: () => switchUiMode('desktop') }, '桌面双栏'))),

          // 棋谱库快捷管理
          h('div', { style: { ...glassCard, display: 'flex', flexDirection: 'column', gap: 8 } },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
              h('strong', { style: { fontSize: 13 } }, `棋谱库（${libEntries.length}）`),
              h('button', { type: 'button', style: { ...miniButton, minHeight: 32, fontSize: 12 }, onClick: () => void refreshLibrary() }, '刷新')),
            libEntries.length === 0
              ? h('div', { style: { fontSize: 12, opacity: 0.65 } }, '暂无保存的棋谱，先在棋魂里保存一局吧。')
              : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflow: 'auto' } },
                  ...libEntries.map((item) => h('div', {
                    key: item.id,
                    style: { display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: 8, background: 'rgba(2,6,23,0.4)', border: '1px solid rgba(148,163,184,0.14)' },
                  },
                  h('div', { style: { flex: 1, minWidth: 0 } },
                    h('div', { style: { fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, item.name),
                    h('div', { style: { fontSize: 11, opacity: 0.65 } }, `${item.source === 'study' ? '打谱' : '复盘'} · ${item.moveCount} 手 · ${item.createdAt.slice(0, 10)}`)),
                  h('button', { type: 'button', disabled: libBusy === item.id, style: { ...miniButton, minHeight: 34, fontSize: 12 }, onClick: () => void openFromLibrary(item.id, item.name) }, libBusy === item.id ? '载入中…' : '打开'),
                  h('button', { type: 'button', disabled: libBusy === item.id, style: { ...miniButton, minHeight: 34, fontSize: 12, color: '#fca5a5' }, onClick: () => void deleteFromLibrary(item.id, item.name) }, '删'))))),

          h('div', { style: { fontSize: 11, opacity: 0.55, lineHeight: 1.45 } },
            '说明：当前棋力估计处于实验阶段（未校准）；Human SL 人类风格诊断需等待权重接入，暂未开放入口。'));

        const renderConsole = () => h('div', { style: { display: 'flex', flexDirection: 'column', minWidth: 0 } },
          message ? h('div', { style: { marginBottom: 8, padding: '6px 10px', borderRadius: 8, background: 'rgba(232,196,121,0.14)', border: '1px solid rgba(232,196,121,0.35)', fontSize: 12, color: '#fde68a' } }, message) : null,
          h('div', { style: { display: 'flex', borderBottom: '1px solid rgba(148, 163, 184, 0.22)' } },
            tabButton('analysis', '分析', tab, setTab),
            tabButton('report', '复盘报告', tab, setTab),
            tabButton('settings', '设置', tab, setTab)),
          tab === 'analysis'
            ? renderAnalysis()
            : tab === 'report'
              ? h(ReviewReportPanel, {
                  React, h, result: reportResult, currentRevision: analysisRevision,
                  loading: reportLoading, progressText: reportProgress, error: reportError,
                  phase: reportPhase, onPhaseChange: setReportPhase,
                  onGenerate: () => void generateReport(),
                  onCancel: () => void cancelReport(),
                  onJumpToTurn: jumpToTurn,
                  buttonStyle: miniButton,
                  primaryButtonStyle: primaryButton,
                })
              : renderSettings());

        return h('div', {
          className: 'gosoul-main',
          style: {
            height: '100%', overflowX: 'hidden', overflowY: 'auto', boxSizing: 'border-box', padding: '10px 12px 28px',
            background: 'transparent', color: 'var(--dsw-alias-label-primary, #e6edf3)',
            fontFamily: 'var(--dsw-font-family, system-ui, sans-serif)',
          },
        },
        h('style', null, '.gosoul-main .gosoul-board svg{width:100%;height:auto;display:block;border-radius:6px}'
          + '.gosoul-main .gb-wood{fill:#dcb35c}.gosoul-main .gb-grid{stroke:#6b4f1d;stroke-width:1;fill:none}'
          + '.gosoul-main .gb-star{fill:#6b4f1d}.gosoul-main .gb-coords text{font:11px system-ui,sans-serif;fill:#6b4f1d;text-anchor:middle;dominant-baseline:central}'
          + '.gosoul-main .gb-num{font:600 13px system-ui,sans-serif;text-anchor:middle;dominant-baseline:central;pointer-events:none}'
          + '.gosoul-main .gb-num.on-b{fill:#fff}.gosoul-main .gb-num.on-w{fill:#111}'
          + '.gosoul-main .gb-last{fill:none;stroke-width:2;pointer-events:none}.gosoul-main .gb-last.on-b{stroke:#fff}.gosoul-main .gb-last.on-w{stroke:#111}'
          + '.gosoul-main .gb-mk{fill:none;stroke-width:2;pointer-events:none}.gosoul-main .gb-mk.on-b{stroke:#fff}.gosoul-main .gb-mk.on-w{stroke:#111}'
          + '.gosoul-main .gb-cand{cursor:default}.gosoul-main .gb-pt{cursor:pointer}'
          + '.gosoul-main .gb-pt rect{fill:transparent}.gosoul-main .gb-ghost{opacity:0;pointer-events:none}'
          + '.gosoul-main .gb-pt:hover .gb-ghost{opacity:.4}.gosoul-main .gb-ghost.gb-b{fill:#111}.gosoul-main .gb-ghost.gb-w{fill:#fff}'
          + '.gosoul-main .gb-wr{fill:#fff;text-anchor:middle;dominant-baseline:central;pointer-events:none;paint-order:stroke;stroke:rgba(0,0,0,.55);stroke-width:2.2px;font:700 11px system-ui,sans-serif}'
          + '.gosoul-main .gb-sc{fill:#fff;text-anchor:middle;dominant-baseline:central;pointer-events:none;paint-order:stroke;stroke:rgba(0,0,0,.55);stroke-width:2.2px;font:600 9px system-ui,sans-serif}'
          + '.gosoul-main .gb-pvstone{opacity:.84;pointer-events:none}'),

        h('div', { style: { maxWidth: isDesktopDual ? 1200 : 720, margin: '0 auto' } },
          // 顶栏（含壁纸半透明卡 + 引擎状态 + 主干/分支占位 + 关闭 ×）
          h('div', { style: { ...glassCard, display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, padding: '8px 10px' } },
            h('span', { style: { width: 26, height: 26, display: 'inline-flex', color: '#e8c479', flexShrink: 0 } }, h(SidebarIcon, { size: 26 })),
            h('div', { style: { display: 'flex', flexDirection: 'column', lineHeight: 1.15 } },
              h('strong', { style: { fontSize: 15, letterSpacing: '.04em' } }, '棋魂'),
              h('span', { style: { fontSize: 10, opacity: 0.6 } }, 'GoSoul')),
            // 主干/分支前瞻占位徽章
            snap
              ? h('button', {
                  type: 'button',
                  title: '主干/分支锚点占位（点击回到第 0 手主干）',
                  onClick: () => { navigate('start'); setMessage('已回到主干起点'); },
                  style: {
                    marginLeft: 6, padding: '3px 8px', borderRadius: 99, fontSize: 11, cursor: 'pointer',
                    border: '1px solid rgba(148,163,184,0.28)', background: 'rgba(2,6,23,0.4)', color: '#cbd5e1',
                  },
                }, mode === 'research' ? '研究中 · 回到主干' : (hasVariations ? '含分支 · 主干' : '主干'))
              : null,
            h('span', { style: { flex: 1 } }),
            h('span', { title: engine?.error ?? engineState, style: { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, opacity: 0.85 } },
              h('i', { style: { width: 8, height: 8, borderRadius: 4, background: ENGINE_TONE[engineState] } }),
              ENGINE_LABEL[engineState]),
            h('button', {
              type: 'button', onClick: props.onClose, 'aria-label': '关闭棋魂工作台',
              style: { width: 34, height: 34, borderRadius: 17, border: '1px solid rgba(148,163,184,0.32)', background: 'rgba(2,6,23,0.4)', color: 'inherit', cursor: 'pointer', flexShrink: 0 },
            }, '×')),

          error
            ? h('div', { style: { ...glassCard, borderColor: 'rgba(224,93,93,0.5)', color: '#ffb4a8', fontSize: 13 } }, `连接宿主失败：${error}`)
            : snap
              ? h('div', {
                  style: isDesktopDual
                    ? { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 380px', gap: 16, alignItems: 'start' }
                    : { display: 'flex', flexDirection: 'column', gap: 10 },
                },
                // 左侧 / 顶部：模式栏 + 棋盘 + 导航与快捷动作
                h('div', { style: { minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 } },
                  h('div', { style: { display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' } },
                    ...MODES.map((m) => h('button', {
                      key: m, type: 'button', onClick: () => { setMode(m); setMessage(''); },
                      'aria-pressed': m === mode,
                      style: m === mode ? primaryButton : miniButton,
                    }, MODE_LABELS[m])),
                    h('span', { style: { flex: 1 } }),
                    h('span', { style: { fontSize: 12, opacity: 0.78 } }, `${snap.moveNumber}/${Math.max(0, snap.line.length - 1)} 手 · ${turn}方`)),

                  h('div', {
                    className: 'gosoul-board',
                    onClick: playAt,
                    style: { width: '100%', maxWidth: isDesktopDual ? 740 : 560, margin: '0 auto', aspectRatio: '1 / 1', background: '#d8b46a', borderRadius: 8, padding: 6, boxSizing: 'border-box', boxShadow: '0 8px 24px rgba(0,0,0,0.35)' },
                    dangerouslySetInnerHTML: { __html: boardHtmlForUi(boardState(snap, mode, evaluation ?? undefined, 'gosoul-main-board', quality, showPv)) },
                  }),

                  h('div', { style: { ...glassCard, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                    h('button', { type: 'button', onClick: () => navigate('start'), style: miniButton }, '⏮'),
                    h('button', { type: 'button', onClick: () => navigate('prev'), style: miniButton }, '上一手'),
                    h('button', { type: 'button', onClick: () => navigate('next'), style: miniButton }, '下一手'),
                    h('button', { type: 'button', onClick: () => navigate('end'), style: miniButton }, '⏭'),
                    h('span', { style: { flex: 1 } }),
                    quality ? h('span', { style: { fontSize: 12, color: quality.color, fontWeight: 600 } }, `${quality.label}${quality.kind === 'best' ? '' : ` · 亏 ${quality.loss.toFixed(1)} 目`}`) : null),

                  h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                    h('button', { type: 'button', onClick: () => { navigate('start'); setMessage('已回到第 0 手'); }, style: miniButton, disabled: snap.moveNumber === 0 }, '回到 0 手'),
                    h('button', { type: 'button', onClick: () => void newGame(), style: miniButton }, '新建棋局'),
                    h('button', { type: 'button', onClick: () => fileRef.current?.click(), style: miniButton }, '导入 SGF'),
                    h('button', { type: 'button', onClick: () => void exportSgfFile(), style: miniButton }, '导出 SGF'),
                    h('button', { type: 'button', onClick: () => void saveToLibrary(), style: primaryButton }, '保存棋谱'),
                    h('input', {
                      ref: fileRef, type: 'file', accept: '.sgf,application/x-go-sgf,text/plain', style: { display: 'none' },
                      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                        const file = e.target.files?.[0];
                        if (file) void importSgf(file);
                        e.target.value = '';
                      },
                    }))),

                // 右侧 / 底部：控制台
                renderConsole())
              : h('div', { style: { ...glassCard, padding: 24, opacity: 0.75, fontSize: 13 } }, '正在连接棋局…')));
      }

      return {
        inject: ['slots', 'layout'],
        apply(ctx: any): void {
          setTimeout(() => {
            try {
              diag('env', {
                weLayers: document.querySelectorAll('.we-layer').length,
                bodyBg: getComputedStyle(document.body).backgroundColor,
                rootMain: !!document.querySelector('.gosoul-main'),
              });
            } catch { /* 忽略 */ }
          }, 1500);
          const close = (): void => {
            try { ctx.layout?.selectPanel?.(null); } catch { /* 由侧栏「对话」关闭 */ }
          };
          try {
            ctx.slots.inject('main', () => {
              const dispose = ctx.slots.register({ name: 'main', key: PANEL_ID }, () => h(Workbench, { onClose: close }));
              return dispose;
            });
            const SettingsPage = createSettingsPage({ React, h, onOpenWorkbench: () => ctx.layout?.selectPanel?.(PANEL_ID) });
            ctx.slots.inject('settings.section', () => {
              const dispose = ctx.slots.register({ name: 'settings.section', id: 'gosoul', order: 60, label: () => '棋魂' }, SettingsPage);
              return dispose;
            });
            ctx.slots.inject('sidebar.panellist', () => {
              const dispose = ctx.slots.register(
                { name: 'sidebar.panellist', id: PANEL_ID, order: 29, label: () => '棋魂' },
                (props: { size?: number }) => h(SidebarIcon, { size: props?.size }),
              );
              return dispose;
            });
          } catch (error) {
            diag('apply-fail', { error: error instanceof Error ? error.message : String(error) });
          }
        },
      };
    },
  });
}

export {};
