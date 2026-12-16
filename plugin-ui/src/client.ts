import { LatestNavigation } from './navigation';
/**
 * GoSoul UI：侧栏「棋魂」入口 + 涨棋网式四页产品生态（首页 / 棋谱库 / 复盘 / 我的）。
 *
 * 入口沿用 DSH 稳定模式：main 面板 + sidebar.panellist + settings.section。
 * 只消费 /api/gosoul/rpc 现有契约，不重算算法，不伪造未实现能力。
 */
import { ReliableNavigation } from './reliable-navigation';
import {
  MODES, MODE_BEHAVIOR, MODE_LABELS, RULES_OPTIONS, SETTINGS_PRESETS, RANK_COLORS, RemoteGame, assessTerritory, buildPvPreview, classifyPlayedMove, defaultKomiForRules, deriveAnalysisStatus, displayRulesLabel, listBranches, nextKomiOnRuleSwitch, parseKomi, pickEvaluation, renderBoardSvg, rulesLabel, shouldAcceptEvaluation, isBranchRoute, nearestTrunkNode,
  type RemoteSnapshotStamp, type EvalIdentity, type MoveQuality, type BoardViewState, type EngineStatusView, type Mode, type StoredEvaluation, type TerritoryAssessment,
} from '@gosoul/board-ui';
import { gtpToPoint, pointToGtp, type Evaluation, type GameInfo, type GameSnapshot, type Point } from '@gosoul/core';
import type { GamePhase, ReviewUiReportPayload } from '@gosoul/evaluator';
import { createSettingsPage } from './settings';
import { ReviewReportPanel } from './review-report-panel';
import { HomePage } from './home-page';
import { LibraryPage, type LibraryEntryItem } from './library-page';
import { MinePage } from './mine-page';
import { TsumegoPage } from './tsumego-page';
import { CommentaryPanel } from './commentary-panel';
import { ENGINE_LABEL, ENGINE_TONE, THEME_TOKENS, glassCard, miniButton, primaryButton } from './ui-theme';

declare global {
  interface Window {
    __ModuleLoader__: { load(mod: { id: string; factory: (require: (id: string) => unknown) => unknown }): void };
  }
}

const PANEL_ID = 'gosoul';
const API = '/api/gosoul/rpc';
const DIAG = '/api/go-katago/diag';

type TopPage = 'home' | 'library' | 'review' | 'tsumego' | 'mine';

interface UiRpc {
  call<T>(type: string, payload?: unknown): Promise<T>;
  subscribe(listener: (event: { bootId?: string; docEpoch?: number; seq: number; type: string; payload: unknown; analysisRevision: number }) => void): () => void;
}

interface EvaluationEvent { nodeId: string; analysisRevision: number; docEpoch?: number; evaluation: Evaluation }
interface ReviewProgressEvent { requestId?: string; phase?: string; done?: number; total?: number }
interface Replacement {
  snapshot: GameSnapshot;
  stamp: RemoteSnapshotStamp;
  analysisRevision: number;
  entry?: { black?: string; white?: string };
}
interface ReviewReportRpcResult {
  analysisKey?: string;
  targetNodeId?: string;
  report: ReviewUiReportPayload['report'];
  payload: ReviewUiReportPayload;
  analysisRevision: number;
  requestId: string;
}
interface DeployStatusView { status: string; message: string; version?: string; executable?: string; modelPath?: string; error?: string }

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
    }).catch(() => {});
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

      function stoneDot(color: 'B' | 'W'): any {
        return h('span', {
          style: {
            display: 'inline-block', width: 10, height: 10, borderRadius: '50%', flex: '0 0 10px',
            background: color === 'B' ? '#111' : '#fff',
            border: color === 'B' ? '1px solid #6b7280' : '1px solid #cbd5e1',
            boxShadow: 'inset 0 0 2px rgba(0,0,0,0.35)',
          },
        });
      }

      const normalizeRuleKey = (r: string | undefined): string => (r ?? '').trim().toLowerCase();

      function boardState(snap: GameSnapshot, mode: Mode, evaluation: Evaluation | undefined, uid: string, quality?: MoveQuality, pvIndex?: number | null, showTerritory?: boolean, territory?: TerritoryAssessment | null, previewPv?: string[] | null, staleEval?: boolean): BoardViewState {
        const behavior = MODE_BEHAVIOR[mode];
        const candidates = behavior.showCandidates && evaluation ? evaluation.candidates.slice(0, 8) : [];
        return {
          size: snap.size, board: snap.board, moveOrder: snap.moveOrder, lastMove: snap.lastMove,
          koPoint: snap.koPoint, nextPlayer: snap.nextPlayer, markers: snap.markers,
          ...(previewPv?.length ? (() => {
            const preview = buildPvPreview(previewPv, { size: snap.size, board: snap.board, toPlay: evaluation?.toPlay ?? snap.nextPlayer });
            return { previewPv: preview.drawable.map((step) => ({ point: step.point!, color: step.color, n: step.index })) };
          })() : {}),
          candidates, candidatesToPlay: evaluation?.toPlay ?? snap.nextPlayer,
          ...(staleEval ? { dimCandidates: true } : {}),
          ...(showTerritory && evaluation?.ownership ? { ownership: evaluation.ownership, ...(territory ? { deadStones: territory.deadStones } : {}) } : {}),
          showMoveNumbers: behavior.defaultMoveNumbers, lastN: 8, showCoords: true,
          perspective: 'black', interactive: behavior.allowPlay && snap.trusted, uid,
          ...(quality && quality.kind !== 'best' ? { qualityColor: quality.color } : {}),
          ...(pvIndex !== null && pvIndex !== undefined && evaluation ? { pvIndex } : {}),
        };
      }

      const fmtPct = (v: number): string => `${(v * 100).toFixed(1)}%`;
      const fmtLead = (v: number): string => `${v >= 0 ? '黑' : '白'}+${Math.abs(v).toFixed(1)}`;

      function splitMatchTitle(title: string): { black?: string; white?: string } {
        const clean = title.replace(/\.sgf$/i, '').trim();
        const m = clean.match(/^(.+?)\s*(?:vs\.?|VS\.?|对|[-—])\s*(.+)$/);
        return m ? { black: m[1]!.trim(), white: m[2]!.trim() } : {};
      }

      function resolvePlayers(
        info: GameInfo,
        meta?: { black?: string; white?: string; fallbackBlack?: string; fallbackWhite?: string },
      ): { black: string; white: string } {
        let black = (meta?.black || info.playerBlack || info.extra?.PB?.[0] || info.extra?.BT?.[0] || '').trim();
        let white = (meta?.white || info.playerWhite || info.extra?.PW?.[0] || info.extra?.WT?.[0] || '').trim();
        if ((!black || !white) && info.name) {
          const parsed = splitMatchTitle(info.name);
          if (!black && parsed.black) black = parsed.black;
          if (!white && parsed.white) white = parsed.white;
        }
        if (!black && meta?.fallbackBlack) black = meta.fallbackBlack;
        if (!white && meta?.fallbackWhite) white = meta.fallbackWhite;
        return { black: black || '黑方', white: white || '白方' };
      }

      function formatRankAndCaptures(rawRank: string | undefined, captures: number): string {
        const r = (rawRank ?? '').trim();
        const validRank = r && !/^(0|-|\?|unknown)$/i.test(r) ? r : '';
        return validRank ? `${validRank} · 提 ${captures} 子` : `提 ${captures} 子`;
      }

      function formatSgfResult(rawResult: string | undefined, totalMoves: number): string {
        const raw = (rawResult ?? '').trim();
        if (!raw) return totalMoves > 0 ? '对局结果未标' : '进行中';
        if (/^B\+R(esign)?$/i.test(raw)) return '黑中盘胜';
        if (/^W\+R(esign)?$/i.test(raw)) return '白中盘胜';
        if (/^B\+T(ime)?$/i.test(raw)) return '黑超时胜';
        if (/^W\+T(ime)?$/i.test(raw)) return '白超时胜';
        if (/^B\+F(orfeit)?$/i.test(raw)) return '黑胜（弃权）';
        if (/^W\+F(orfeit)?$/i.test(raw)) return '白胜（弃权）';
        const bPts = raw.match(/^B\+([0-9]+(?:\.[0-9]+)?)$/i);
        if (bPts) return `黑胜 ${bPts[1]} 目`;
        const wPts = raw.match(/^W\+([0-9]+(?:\.[0-9]+)?)$/i);
        if (wPts) return `白胜 ${wPts[1]} 目`;
        if (/^(0|Draw|Jigo)$/i.test(raw)) return '和棋';
        return raw;
      }
      function boardHtmlForUi(state: BoardViewState): string {
        return renderBoardSvg(state).replace(/<rect class="gb-wood"[^>]*\/>/, '');
      }

      function subTabBtn(id: 'analysis' | 'report' | 'notes' | 'commentary', label: string, current: string, set: (v: 'analysis' | 'report' | 'notes' | 'commentary') => void) {
        return h('button', {
          type: 'button', onClick: () => set(id),
          style: {
            flex: 1, minHeight: 42, padding: '0 8px', border: 0, background: 'transparent',
            color: current === id ? THEME_TOKENS.accent : 'inherit',
            borderBottom: current === id ? `2px solid ${THEME_TOKENS.accent}` : '2px solid transparent',
            cursor: 'pointer', fontSize: 13, fontWeight: current === id ? 600 : 400,
          },
        }, label);
      }

      const NAV_ITEMS: Array<{ id: TopPage; label: string }> = [
        { id: 'home', label: '首页' },
        { id: 'library', label: '棋谱库' },
        { id: 'review', label: '复盘' },
        { id: 'tsumego', label: '死活' },
        { id: 'mine', label: '我的' },
      ];

      function Workbench(props: { onClose: () => void }) {
        const [page, setPage] = React.useState<TopPage>('review');
        const [snap, setSnap] = React.useState<GameSnapshot | null>(null);
        const [dragTurn, setDragTurn] = React.useState<number | null>(null);
        const [storedEval, setStoredEval] = React.useState<StoredEvaluation<Evaluation> | null>(null);
        const [analysisRevision, setAnalysisRevision] = React.useState(0);
        const [docEpoch, setDocEpoch] = React.useState(0);
        const [engine, setEngine] = React.useState<EngineStatusView | undefined>();
        const [deploy, setDeploy] = React.useState<DeployStatusView | null>(null);
        const [deployBusy, setDeployBusy] = React.useState(false);

        const [mode, setMode] = React.useState<Mode>('review');
        const [reviewTab, setReviewTab] = React.useState<'analysis' | 'report' | 'notes' | 'commentary'>('analysis');
        const updateEngine = (next: EngineStatusView): void => {
          setEngine((prev) => prev && (prev.autoVersion ?? 0) > (next.autoVersion ?? 0)
            ? { ...next, autoVersion: prev.autoVersion, autoAnalyze: prev.autoAnalyze } : next);
        };
        const auto = engine?.autoAnalyze === true;
        const [changingAuto, setChangingAuto] = React.useState(false);
        const [error, setError] = React.useState('');
        const [message, setMessage] = React.useState('');
        const [komiDraft, setKomiDraft] = React.useState('7.5');
        const [rulesDraft, setRulesDraft] = React.useState('chinese');
        const [manualKomiDraft, setManualKomiDraft] = React.useState(false);
        const [dirty, setDirty] = React.useState(false);
        const [pvIndex, setPvIndex] = React.useState<number | null>(null);
        const [previewPv, setPreviewPv] = React.useState<string[] | null>(null);
        React.useEffect(() => () => setPreviewPv(null), []);
        const [showTerritory, setShowTerritory] = React.useState(false);
        const resetAnalysisState = (): void => { setStoredEval(null); setPvIndex(null); };
        const [matchMeta, setMatchMeta] = React.useState<{ black?: string; white?: string; result?: string; fallbackBlack?: string; fallbackWhite?: string; title?: string }>({});
        const [editingMatch, setEditingMatch] = React.useState(false);
        const [editingRules, setEditingRules] = React.useState(false);
        const [editBlack, setEditBlack] = React.useState('');
        const [editWhite, setEditWhite] = React.useState('');
        const [editResult, setEditResult] = React.useState('');
        const [savePromptOpen, setSavePromptOpen] = React.useState(false);
        const [saveNameDraft, setSaveNameDraft] = React.useState('');
        const [libAliases, setLibAliases] = React.useState<Record<string, string>>(() => {
          try {
            const raw = localStorage.getItem('gosoul.libAliases');
            return raw ? JSON.parse(raw) as Record<string, string> : {};
          } catch { return {}; }
        });

        // 复盘报告状态
        const [reportResult, setReportResult] = React.useState<ReviewReportRpcResult | null>(null);
        const [reportLoading, setReportLoading] = React.useState(false);
        const [reportProgress, setReportProgress] = React.useState('');
        const [reportError, setReportError] = React.useState('');
        const [reportPhase, setReportPhase] = React.useState<GamePhase>('all');
        const reportReqIdRef = React.useRef<string | null>(null);

        // 棋谱库状态
        const [libEntries, setLibEntries] = React.useState<LibraryEntryItem[]>([]);
        const [libBusy, setLibBusy] = React.useState('');
        const [libQuery, setLibQuery] = React.useState('');
        const [libSource, setLibSource] = React.useState<'all' | 'review' | 'study' | 'import'>('all');
        const [libSort, setLibSort] = React.useState<'recent' | 'moves'>('recent');

        const [uiMode, setUiMode] = React.useState<'mobile' | 'desktop'>(() => {
          try {
            const saved = localStorage.getItem('gosoul.uiMode');
            if (saved === 'desktop' || saved === 'mobile') return saved;
          } catch { /* 忽略 */ }
          // 桌面布局需要同时有宽度和高度；手机横屏常常宽度 >900、高度只有 400 左右，
          // 直接套三栏会把棋盘挤成缩略图。
          return typeof window !== 'undefined' && window.innerWidth >= 900 && window.innerHeight >= 600 ? 'desktop' : 'mobile';
        });
        const [wideViewport, setWideViewport] = React.useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 900 && window.innerHeight >= 600 : false));

        const gameRef = React.useRef<RemoteGame | null>(null);
        const fileRef = React.useRef<HTMLInputElement | null>(null);
        const rpcRef = React.useRef<UiRpc | null>(null);
        const requestedRef = React.useRef('');
        const replacementId = React.useRef(0);
        const reportId = React.useRef(0);
        const navigation = React.useMemo(() =>
          new LatestNavigation(() => gameRef.current, setDragTurn, setMessage), []);
        const cancelNavigation = (): void => navigation.cancel();
        const flushJump = (): void => navigation.release();
        const dirtyRef = React.useRef(false);
        dirtyRef.current = dirty;

        React.useEffect(() => {
          const onResize = (): void => setWideViewport(window.innerWidth >= 900 && window.innerHeight >= 600);
          const onMode = (event: Event): void => setUiMode((event as CustomEvent<string>).detail === 'desktop' ? 'desktop' : 'mobile');
          window.addEventListener('resize', onResize);
          window.addEventListener('gosoul-ui-mode', onMode);
          return () => { window.removeEventListener('resize', onResize); window.removeEventListener('gosoul-ui-mode', onMode); };
        }, []);

        React.useEffect(() => {
          let disposed = false;
          let offSnapshot: (() => void) | undefined;
          const reliable = new ReliableNavigation({
            endpoint: API, pollMs: 220, startAfterSync: true,
            eventTree: () => gameRef.current?.eventTreeBase(),
            onResync: (raw) => {
              const game = gameRef.current;
              if (disposed || !game) throw Error('棋局未连接');
              const data = raw as Replacement & { engine: EngineStatusView };
              cancelNavigation();
              game.resync(data);
              replacementId.current++;
              setEngine(data.engine);
              setMessage('已重新同步棋局');
            },
            onSyncError: () => setMessage('棋局未同步，正在重试'),
          }, '/api/gosoul/navigation', text => { if (!disposed) { setError(text); diag('navigation-error', text); } });
          const transport = reliable.transport;
          const closePage = (event: PageTransitionEvent) => { if (!event.persisted) reliable.close(); };
          window.addEventListener('pagehide', closePage);
          let seq = 0;
          const rpc: UiRpc = {
            async call<T>(type: string, payload?: unknown): Promise<T> {
              const requestId = `ui-${Date.now().toString(36)}-${++seq}`;
              const response = await transport.call({ requestId, type,
                payload: type === 'sync' ? { sinceSeq: 0, boardOnly: true } : payload });
              if (!response.ok) throw new Error(response.error?.message ?? `RPC ${type} 失败`);
              if (type === 'sync' && !disposed) {
                const status = (response.payload as { engine?: EngineStatusView }).engine;
                if (status) updateEngine(status);
              }
              return response.payload as T;
            },
            subscribe: transport.subscribe,
          };
          rpcRef.current = rpc;
          const offEvents = rpc.subscribe((event) => {
            const stamp = gameRef.current?.stamp;
            if (disposed || (stamp && event.bootId && event.bootId !== stamp.bootId)) return;
            if (stamp && event.type !== 'engineStatus' && event.docEpoch !== undefined && event.docEpoch !== stamp.docEpoch) return;
            if (event.type === 'engineStatus') updateEngine(event.payload as EngineStatusView);
            else if (event.type === 'evaluation') {
              const ev = event.payload as EvaluationEvent;
              const game = gameRef.current;
              if (!game) return;
              const liveStamp = game.stamp;
              const incomingId: EvalIdentity = {
                gameEpoch: ev.docEpoch ?? liveStamp?.docEpoch ?? 0,
                nodeId: ev.nodeId,
                analysisRevision: ev.analysisRevision,
              };
              const currentId: EvalIdentity = {
                gameEpoch: liveStamp?.docEpoch ?? 0,
                nodeId: game.getSnapshot().currentId,
                analysisRevision: game.analysisRevision,
              };
              if (!shouldAcceptEvaluation(incomingId, currentId)) return;
              setStoredEval({ identity: incomingId, evaluation: ev.evaluation });
            } else if (event.type === 'reviewProgress') {
              const p = event.payload as ReviewProgressEvent;
              const phaseName = p.phase === 'supplement' ? '定向补算' : p.phase === 'done' ? '完成' : '扫描评估';
              setReportProgress(`${phaseName}${typeof p.done === 'number' && typeof p.total === 'number' ? ` ${p.done}/${p.total}` : ''}`);
            }
          });
          diag('panel-open');
          RemoteGame.connect(rpc, { onError: (e) => diag('rpc-error', String(e)),
            reliableNavigate: (game, node) => reliable.navigate(game, node) })
            .then((game) => {
              if (disposed) { game.dispose(); return; }
              gameRef.current = game;
              const syncSnapEval = (nextSnap: GameSnapshot, rev: number, epoch: number): void => {
                if (!nextSnap.evaluation) { setStoredEval(null); return; }
                const metaMismatch = Math.abs(nextSnap.evaluation.metadata.komi - nextSnap.info.komi) > 1e-9 ||
                  normalizeRuleKey(nextSnap.evaluation.metadata.rules) !== normalizeRuleKey(nextSnap.info.rules);
                setStoredEval({
                  identity: {
                    gameEpoch: epoch,
                    nodeId: nextSnap.currentId,
                    analysisRevision: metaMismatch ? Math.max(0, rev - 1) : rev,
                  },
                  evaluation: nextSnap.evaluation,
                });
              };
              const s = game.getSnapshot();
              const initEpoch = game.stamp?.docEpoch ?? 0;
              setSnap(s);
              setDocEpoch(initEpoch);
              setAnalysisRevision(game.analysisRevision);
              syncSnapEval(s, game.analysisRevision, initEpoch);
              setKomiDraft(String(s.info.komi));
              setRulesDraft(s.info.rules);
              setManualKomiDraft(Boolean(s.info.ruleResolution?.manualKomi));
              let activeEpoch = initEpoch;
              let activeTree = game.stamp?.treeRev;
              let activeBoot = game.stamp?.bootId;
              offSnapshot = game.subscribe(() => {
                const next = game.getSnapshot();
                const nextEpoch = game.stamp?.docEpoch ?? 0;
                if (activeTree !== game.stamp?.treeRev) {
                  activeTree = game.stamp?.treeRev;
                  cancelNavigation();
                }
                if (activeEpoch !== nextEpoch || activeBoot !== game.stamp?.bootId) {
                  activeBoot = game.stamp?.bootId;
                  activeEpoch = nextEpoch;
                  cancelNavigation();
                  reportId.current++;
                  reportReqIdRef.current = null;
                  setReportLoading(false);
                  setReportProgress('');
                  setReportError('');
                  setReportResult(null);
                  requestedRef.current = '';
                  setMatchMeta({});
                  setPreviewPv(null);
                  setEditingMatch(false);
                  setEditingRules(false);
                  setSavePromptOpen(false);
                  setMessage('');
                  dirtyRef.current = false;
                  setDirty(false);
                }
                setSnap(next);
                setDocEpoch(nextEpoch);
                setAnalysisRevision(game.analysisRevision);
                syncSnapEval(next, game.analysisRevision, nextEpoch);
                setPvIndex(null);
                if (!dirtyRef.current) {
                  setKomiDraft(String(next.info.komi));
                  setRulesDraft(next.info.rules);
                  setManualKomiDraft(Boolean(next.info.ruleResolution?.manualKomi));
                }
              });

              void rpc.call<DeployStatusView>('deployStatus').then(setDeploy).catch(() => {});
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
            navigation.cancel(true);
            reportId.current++;
            replacementId.current++;
            offEvents();
            offSnapshot?.();
            gameRef.current?.dispose();
            gameRef.current = null;
            rpcRef.current = null;
            window.removeEventListener('pagehide', closePage);
            reliable.close();
          };
        }, []);

        const previousNodeIdRef = React.useRef<string | null>(null);
        React.useEffect(() => {
          const id = snap?.currentId ?? null;
          if (previousNodeIdRef.current !== null && id !== previousNodeIdRef.current) {
            setPvIndex(null);
            setPreviewPv(null);
          }
          previousNodeIdRef.current = id;
        }, [snap?.currentId]);

        const call = async <T,>(type: string, payload?: unknown): Promise<T | undefined> => {
          try {
            setMessage('');
            return await rpcRef.current!.call<T>(type, payload);
          } catch (e) {
            setMessage(e instanceof Error ? e.message : String(e));
            return undefined;
          }
        };

        const changeAuto = async (enabled: boolean): Promise<void> => {
          if (changingAuto || !engine) return;
          setChangingAuto(true);
          try {
            const result = await call<{ enabled: boolean; autoVersion?: number }>('setAutoAnalyze', { enabled });
            if (result) {
              requestedRef.current = '';
              setEngine((prev) => prev && (prev.autoVersion ?? 0) <= (result.autoVersion ?? 0)
                ? { ...prev, autoAnalyze: result.enabled, autoVersion: result.autoVersion } : prev);
            }
          } finally { setChangingAuto(false); }
        };

        const navigate = (kind: 'prev' | 'next' | 'start' | 'end'): void => {
          const game = gameRef.current;
          if (!game || !snap) return;
          const target = kind === 'prev'
            ? (snap.path.length >= 2 ? snap.path[snap.path.length - 2] : undefined)
            : kind === 'start'
              ? snap.path[0]
              : kind === 'end'
                ? snap.line[snap.line.length - 1]?.id
                : snap.variations[0]?.id;
          if (target) navigation.select(target);
        };

        const jumpToTurn = (turn: number): void => navigation.jump(turn);
        React.useEffect(() => {
          if (page !== 'review') navigation.cancel();
          const release = () => { if (navigation.dragging) navigation.release(); };
          window.addEventListener('blur', release);
          window.addEventListener('pointerup', release);
          window.addEventListener('pointercancel', cancelNavigation);
          return () => {
            window.removeEventListener('blur', release);
            window.removeEventListener('pointerup', release);
            window.removeEventListener('pointercancel', cancelNavigation);
          };
        }, [page, navigation]);

        React.useEffect(() => {
          if (page !== 'review') return;
          const onKey = (event: KeyboardEvent): void => {
            const target = event.target as HTMLElement | null;
            if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            if (event.key === 'ArrowLeft') { event.preventDefault(); navigate('prev'); }
            else if (event.key === 'ArrowRight') { event.preventDefault(); navigate('next'); }
            else if (event.key === 'Home') { event.preventDefault(); navigate('start'); }
            else if (event.key === 'End') { event.preventDefault(); navigate('end'); }
          };
          window.addEventListener('keydown', onKey);
          return () => window.removeEventListener('keydown', onKey);
        }, [page, snap?.currentId]);

        const promoteVariation = async (nodeId: string): Promise<void> => {
          const result = await call('promoteVariation', { nodeId });
          if (result) { setMessage('已将该分支设为主线'); setPvIndex(null); }
        };

        const returnToTrunk = (): void => {
          if (!snap || !gameRef.current) return;
          const target = nearestTrunkNode(snap);
          if (target) navigation.select(target);
          setMessage('已回到主干');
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
          void call<{ queued?: boolean }>('requestAnalysis', { nodeId: snap.currentId, reason: 'manual', mode }).then((res) => {
            if (res?.queued) requestedRef.current = `${docEpoch}:${snap.currentId}:${analysisRevision}:${mode}:fresh`;
          });
        };

        const generateReport = async (): Promise<void> => {
          if (!snap || !rpcRef.current || reportLoading) return;
          const id = ++reportId.current;
          setReportLoading(true);
          setReportError('');
          setReportProgress('准备生成…');
          try {
            const res = await rpcRef.current.call<ReviewReportRpcResult>('reviewReport', { targetNodeId: snap.currentId });
            if (id !== reportId.current) return;
            reportReqIdRef.current = res.requestId;
            setReportResult({ ...res, targetNodeId: snap.currentId });
            setReportProgress('已生成');
          } catch (e) {
            if (id !== reportId.current) return;
            setReportError(e instanceof Error ? e.message : String(e));
            setReportProgress('');
          } finally { if (id === reportId.current) setReportLoading(false); }
        };

        const fullScanAndReport = async (): Promise<void> => {
          if (!snap || !rpcRef.current || reportLoading) return;
          const id = ++reportId.current;
          setReportLoading(true);
          setReportError('');
          setReportProgress('正在取消旧扫描并启动全盘扫描…');
          try {
            await rpcRef.current.call('cancelAll').catch(() => {});
            if (id !== reportId.current) return;
            await rpcRef.current.call('cancelReviewReport', reportReqIdRef.current ? { targetRequestId: reportReqIdRef.current } : {}).catch(() => {});
            if (id !== reportId.current) return;
            await rpcRef.current.call('review', {});
            if (id !== reportId.current) return;
            setReportProgress('正在汇总复盘报告…');
            const res = await rpcRef.current.call<ReviewReportRpcResult>('reviewReport', { targetNodeId: snap.currentId });
            if (id !== reportId.current) return;
            reportReqIdRef.current = res.requestId;
            setReportResult({ ...res, targetNodeId: snap.currentId });
            setReportProgress('全盘扫描并生成完成');
          } catch (e) {
            if (id !== reportId.current) return;
            setReportError(e instanceof Error ? e.message : String(e));
            setReportProgress('');
          } finally { if (id === reportId.current) setReportLoading(false); }
        };

        const cancelReport = async (): Promise<void> => {
          if (!rpcRef.current) return;
          try {
            await rpcRef.current.call('cancelAll').catch(() => {});
            await rpcRef.current.call('cancelReviewReport', reportReqIdRef.current ? { targetRequestId: reportReqIdRef.current } : {});
            setReportProgress('已取消');
          } catch (e) { setReportError(e instanceof Error ? e.message : String(e)); }
        };

        const engineAction = (action: 'engineStart' | 'engineStop' | 'engineRestart'): void => {
          void call(action).then((status) => { if (status) updateEngine(status as EngineStatusView); });
        };

        const refreshDeploy = async (): Promise<void> => {
          const d = await call<DeployStatusView>('deployStatus');
          if (d) setDeploy(d);
        };

        const installDeploy = async (): Promise<void> => {
          setDeployBusy(true);
          const d = await call<DeployStatusView>('deployInstall');
          setDeployBusy(false);
          if (d) { setDeploy(d); setMessage(d.message); }
        };

        // Opening, importing and creating share the same intent and document boundary.
        const beginReplacement = (): number => {
          cancelNavigation();
          setLibBusy('');
          return ++replacementId.current;
        };
        const replace = async (id: number, type: 'loadSgf' | 'libraryOpen', payload: unknown) => {
          const game = gameRef.current;
          const rpc = rpcRef.current;
          if (!game || !rpc || id !== replacementId.current) return;
          try {
            const result = await rpc.call<Replacement>(type, payload);
            if (game !== gameRef.current || id !== replacementId.current) return;
            // Same-document metadata is still needed if the event arrived first.
            game.adoptSnapshot(result);
            const current = game.stamp;
            if (current && (current.bootId !== result.stamp?.bootId ||
                current.docEpoch !== result.stamp.docEpoch)) return;
            if (current && current.rev !== result.stamp.rev) {
              // The intended document opened and was edited before the reply.
              // Complete the page transition without applying stale metadata or resetting analysis.
              if (current.rev > result.stamp.rev) setPage('review');
              return;
            }
            return result;
          } catch (error) {
            if (id !== replacementId.current) return;
            setMessage(error instanceof Error ? error.message : String(error));
            // A concurrent replacement might have committed even if this one failed.
            // A BUSY response can precede the other writer's commit.
            let latest = await rpc.call<Replacement & { replacing?: boolean }>('snapshot').catch(() => undefined);
            for (const ms of [25, 50, 100, 250, 500]) {
              if (!latest?.replacing || id !== replacementId.current) break;
              await new Promise(resolve => setTimeout(resolve, ms));
              latest = await rpc.call<Replacement & { replacing?: boolean }>('snapshot').catch(() => undefined);
            }
            if (latest?.replacing && id === replacementId.current) setMessage('切换仍在进行，棋局未同步');
            if (latest && id === replacementId.current) game.adoptSnapshot(latest);
          } finally {
            if (id === replacementId.current) setLibBusy('');
          }
        };

        const newGame = async (): Promise<void> => {
          if (!snap) return;
          if (typeof window !== 'undefined' && !window.confirm('新建空棋局会清空当前变化树，确定？')) return;
          // 新局使用正常默认贴目，绝不再继承异常 KM[375] 之类的脏值。
          const blank = '(;GM[1]FF[4]CA[UTF-8]AP[dsh-go:0.1]SZ[19]KM[7.5]RU[chinese])';
          const result = await replace(beginReplacement(), 'loadSgf', { sgf: blank });
          if (result) { requestedRef.current = ''; setReportResult(null); setMatchMeta({}); setEditingMatch(false); setSavePromptOpen(false); resetAnalysisState(); setKomiDraft('7.5'); setRulesDraft('chinese'); setDirty(false); setMessage('已新建空棋局'); setPage('review'); }
        };

        const importSgf = async (file: File): Promise<void> => {
          if (file.size > 5 * 1024 * 1024) { setMessage('SGF 超过 5MB'); return; }
          try {
            const id = beginReplacement();
            const text = await file.text();
            const result = await replace(id, 'loadSgf', { sgf: text, mode: 'lenient', defaultRules: 'chinese' });
            if (result) {
              const title = file.name.replace(/\.sgf$/i, '').trim();
              const parsed = splitMatchTitle(title);
              setMatchMeta({ fallbackBlack: parsed.black, fallbackWhite: parsed.white, title });
              setEditingMatch(false);
              setSavePromptOpen(false);
              requestedRef.current = '';
              setReportResult(null);
              resetAnalysisState();
              setMessage(`已导入 ${file.name}`);
              setPage('review');
            }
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

        const importLibraryUrl = async (url: string, customName?: string, importId?: string): Promise<void> => {
          const res = await call<{ entry: LibraryEntryItem; platform: string }>('libraryImportUrl', { url, name: customName, importId });
          if (res?.entry) {
            setMessage(`已从 ${res.platform} 转换并存入「${res.entry.name}」`);
            await refreshLibrary();
          }
        };

        const cancelLibraryImport = async (importId: string): Promise<void> => {
          await call('libraryImportCancel', { importId });
        };

        const refreshLibrary = async (): Promise<void> => {
          const res = await call<{ entries: LibraryEntryItem[] }>('libraryList');
          if (res) setLibEntries(res.entries);
        };

        const saveToLibrary = async (customName?: string): Promise<void> => {
          if (!snap || !rpcRef.current) return;
          const exported = await call<{ sgf: string }>('exportSgf');
          if (!exported?.sgf) return;
          const curPlayers = resolvePlayers(snap.info, matchMeta);
          const fallbackName = matchMeta.title || `${curPlayers.black} vs ${curPlayers.white}`;
          const name = (customName ?? fallbackName).trim() || fallbackName;
          const byId = new Map(snap.line.map((entry) => [entry.id, entry]));
          const cursorPath = snap.path.slice(1).map((id) => byId.get(id)?.move).filter((move): move is NonNullable<typeof move> => !!move)
            .map((move) => ({ color: move.color, point: move.point }));
          const entry = await call<{ id: string }>('librarySave', { name, sgf: exported.sgf, source: mode === 'kifu' ? 'study' : 'review', cursorNodeId: snap.currentId, cursorPath, cursorMoveNumber: snap.path.length - 1 });
          if (entry) { setSavePromptOpen(false); setMessage(`已保存「${name}」到棋谱库`); void refreshLibrary(); }
        };

        const renameLibraryEntry = (id: string, nextName: string): void => {
          setLibAliases((prev) => {
            const next = { ...prev, [id]: nextName };
            try { localStorage.setItem('gosoul.libAliases', JSON.stringify(next)); } catch { /* 忽略 */ }
            return next;
          });
          setMessage(`已将棋谱重命名为「${nextName}」`);
        };

        const openFromLibrary = async (id: string, title: string): Promise<void> => {
          const intent = beginReplacement();
          setLibBusy(id);
          setMessage(`正在打开「${title}」…`);
          const res = await replace(intent, 'libraryOpen', { id, restore: 'start' });
          if (res && intent === replacementId.current) {
            const parsed = splitMatchTitle(title);
            const entry = res.entry;
            setMatchMeta({
              fallbackBlack: entry?.black || parsed.black, fallbackWhite: entry?.white || parsed.white, title,
            });
            setEditingMatch(false);
            setSavePromptOpen(false);
            requestedRef.current = '';
            setReportResult(null);
            resetAnalysisState();
            setMessage(`已打开「${title}」（第 ${gameRef.current?.getSnapshot().moveNumber ?? 0} 手主干）`);
            setPage('review');
            setReviewTab('analysis');
          }
        };

        const deleteFromLibrary = async (id: string, title: string): Promise<void> => {
          if (typeof window !== 'undefined' && !window.confirm(`确定删除棋谱「${title}」？`)) return;
          setLibBusy(id);
          const res = await call('libraryDelete', { id });
          setLibBusy('');
          if (res) { setMessage(`已删除「${title}」`); void refreshLibrary(); }
        };

        const applySettings = async (override?: { komi?: number; rules?: string; manualKomi?: boolean }): Promise<void> => {
          const nextKomiRaw = override?.komi !== undefined ? String(override.komi) : komiDraft;
          const nextRules = override?.rules ?? rulesDraft;
          const nextManualKomi = override?.manualKomi !== undefined ? override.manualKomi : manualKomiDraft;
          const parsed = parseKomi(nextKomiRaw);
          if (!parsed.ok) { setMessage(parsed.error); return; }
          if (!RULES_OPTIONS.some((r) => r.value === nextRules)) { setMessage('不支持的规则'); return; }
          const result = await call<{ info?: GameSnapshot['info'] }>('setInfo', { komi: parsed.value, rules: nextRules, manualKomi: nextManualKomi });
          if (result) {
            setKomiDraft(String(parsed.value));
            setRulesDraft(nextRules);
            setManualKomiDraft(nextManualKomi);
            setDirty(false);
            setEditingRules(false);
            setReportResult(null);
            resetAnalysisState();
            setMessage(`已切换为 ${rulesLabel(nextRules)} · ${nextManualKomi ? '自定义贴目' : '贴'} ${parsed.value} 目`);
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

        const currentIdentity: EvalIdentity = { gameEpoch: docEpoch, nodeId: snap?.currentId ?? '', analysisRevision };
        const picked = snap ? pickEvaluation(storedEval, currentIdentity) : { validity: 'none' as const, evaluation: null, dim: false };
        const metadataMismatch = !!picked.evaluation && !!snap && (
          Math.abs(picked.evaluation.metadata.komi - snap.info.komi) > 1e-9 ||
          normalizeRuleKey(picked.evaluation.metadata.rules) !== normalizeRuleKey(snap.info.rules)
        );
        const effectiveValidity = metadataMismatch ? 'stale-revision' : picked.validity;
        const evaluation = picked.evaluation;
        const stale = effectiveValidity === 'stale-revision';
        const analysisStatus = deriveAnalysisStatus({
          aiHidden: mode === 'kifu',
          engineState: engine?.state ?? 'stopped',
          engineError: engine?.error ?? null,
          trusted: snap?.trusted,
          autoAnalyze: auto,
          requestInFlight: Boolean(engine && engine.queue.inFlight + engine.queue.pending > 0),
          validity: effectiveValidity,
          isFinal: evaluation?.isFinal,
          visits: evaluation?.visits,
        });
        const showAi = mode !== 'kifu';
        const candidateList = showAi && evaluation && analysisStatus.showCandidates ? evaluation.candidates.slice(0, 5) : [];

        // Only an analysis input change creates work. A gesture can pause an
        // outstanding timer, but ending it cannot re-arm a dispatched request.
        const autoPending = React.useRef(false);
        React.useEffect(() => {
          autoPending.current = true;
        }, [docEpoch, snap?.currentId, analysisRevision, auto, changingAuto, mode, engine?.state, page, stale]);
        React.useEffect(() => {
          if (dragTurn !== null || !snap || changingAuto || !auto || mode === 'kifu' || page !== 'review') return;
          if (!engine || engine.state !== 'ready') return;
          const key = `${docEpoch}:${snap.currentId}:${analysisRevision}:${mode}:${stale ? 'stale' : 'fresh'}`;
          if (!autoPending.current || requestedRef.current === key) return;
          let cancelled = false;
          const dispatch = (): void => {
            if (cancelled || !rpcRef.current || requestedRef.current === key) return;
            // Pointer down without a value change does not update dragTurn.
            if (navigation.dragging) {
              timer = setTimeout(dispatch, 180);
              return;
            }
            autoPending.current = false;
            void rpcRef.current.call<{ queued?: boolean }>('requestAnalysis', { nodeId: snap.currentId, reason: 'navigate', mode })
              .then((res) => {
                if (!cancelled && res?.queued) requestedRef.current = key;
              })
              .catch((e: Error) => {
                if (!cancelled) setMessage(`分析请求失败：${e.message}`);
              });
          };
          let timer = setTimeout(dispatch, 180);
          return () => { cancelled = true; clearTimeout(timer); };
        }, [dragTurn, docEpoch, snap?.currentId, analysisRevision, auto, changingAuto, mode, engine?.state, page, stale]);
        // Slider feedback, engine logs and report progress do not change the board.
        const analysisKey = React.useMemo(() => snap && (reviewTab === 'report' || reviewTab === 'commentary')
          ? JSON.stringify([analysisRevision, snap.line.map(n => [n.id, n.evaluationRev ?? 0])]) : undefined,
          [snap, reviewTab, analysisRevision]);
        const board = React.useMemo(() => {
          if (!snap || page !== 'review') return null;
          const i = snap.line.findIndex((entry) => entry.id === snap.currentId);
          const current = snap.line[i];
          const quality = current?.move
            ? classifyPlayedMove(snap.line[i - 1]?.evaluation, current.evaluation, current.move.color)
            : undefined;
          const territory = showTerritory && evaluation?.ownership
            ? assessTerritory({
                size: snap.size, board: snap.board, ownership: evaluation.ownership,
                rules: snap.info.rules, komi: snap.info.komi, captures: snap.captures,
              })
            : null;
          const html = boardHtmlForUi(boardState(snap, mode, evaluation ?? undefined,
            'gosoul-main-board', quality, pvIndex, showTerritory, territory, previewPv, stale));
          return { territory, quality, markup: { __html: html } };
        }, [snap, page, mode, evaluation, pvIndex, showTerritory, previewPv, stale]);
        const quality = board?.quality;
        const turn = snap?.nextPlayer === 'W' ? '白' : '黑';
        const engineState = engine?.state ?? 'stopped';
        const isDesktop = uiMode === 'desktop' && wideViewport;
        const hasVariations = !!snap && snap.variations.length > 1;

        const renderAnalysisTab = (): any => {
          const parts: any[] = [
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
              h('button', { type: 'button', onClick: analyzeNow, style: primaryButton, disabled: engineState !== 'ready' }, '分析当前'),
              mode === 'review' ? h('button', { type: 'button', onClick: () => { setMode('research'); setMessage('已进入研究模式：可在棋盘落子，主干保留'); }, style: miniButton }, '深入研究') : null,
              h('button', {
                type: 'button', onClick: () => { void call('cancelAnalysis'); }, style: miniButton,
                disabled: !(engine && engine.queue.pending + engine.queue.inFlight > 0),
              }, '取消'),
              h('label', { style: { fontSize: 12, opacity: 0.78, display: 'inline-flex', gap: 4, alignItems: 'center', marginLeft: 'auto' } },
                h('input', { type: 'checkbox', checked: auto, disabled: !engine || changingAuto, onChange: (e: React.ChangeEvent<HTMLInputElement>) => void changeAuto(e.target.checked) }), '自动分析')),
          ];
          if (!showAi) {
            parts.push(h('div', { style: { ...glassCard, marginTop: 10, fontSize: 13, opacity: 0.78 } }, '打谱模式：AI 候选与胜率已隐藏，防止剧透。'));
          } else if (!evaluation) {
            parts.push(h('div', { style: { ...glassCard, marginTop: 10, fontSize: 13, opacity: 0.78 } },
              engineState === 'ready' ? '暂无当前局面评估，点击「分析当前」开始计算。' : '引擎未连接，请前往「我的」启动 KataGo 引擎。'));
          } else {
            const rows: any[] = [];
            if (stale) rows.push(h('div', { style: { fontSize: 12, color: '#fde68a', marginBottom: 6 } }, '设置已更改，待重新分析；旧评估仅作参考'));
            rows.push(h('div', { style: { display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 14, alignItems: 'baseline' } },
              h('span', null, '黑胜率 ', h('b', null, fmtPct(evaluation.winrate))),
              h('span', null, '目差 ', h('b', null, fmtLead(evaluation.scoreLead))),
              h('span', { style: { fontSize: 12, opacity: 0.68 } }, `${evaluation.visits} visits · ${evaluation.isFinal ? '完成' : '搜索中'}`)));
            if (candidateList.length) {
              rows.push(h('div', { style: { fontSize: 11, opacity: 0.7, marginTop: 6 } },
                pvIndex !== null
                  ? `已显示第 ${pvIndex + 1} 选变化图（再点一次收起，或点其他选点切换）`
                  : '点击下方选点查看对应变化图，再次点击收起'));
              rows.push(h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 } },
                ...candidateList.map((c, i) => {
                  const active = pvIndex === i;
                  const cColor = RANK_COLORS[i] ?? '#7f8ea3';
                  return h('button', {
                    key: c.gtp,
                    type: 'button',
                    'aria-pressed': active,
                    onClick: () => setPvIndex((cur) => (cur === i ? null : i)),
                    style: {
                      padding: '6px 9px', borderRadius: 7, cursor: 'pointer', fontSize: 12,
                      background: active ? THEME_TOKENS.accentBg : 'rgba(2, 6, 23, 0.45)',
                      border: `${active ? '1.5px' : '1px'} solid ${cColor}`,
                      color: cColor,
                      fontWeight: active ? 700 : 500,
                      opacity: stale ? 0.55 : 1,
                    },
                  }, `${i === 0 ? '一选' : i === 1 ? '二选' : i === 2 ? '三选' : `${i + 1}选`} ${c.gtp} · ${fmtPct(c.winrate)} · ${fmtLead(c.scoreLead)}`);
                })));
            }
            parts.push(h('div', { style: { ...glassCard, marginTop: 10 } }, ...rows));
          }
          return h('div', { style: { paddingTop: 10 } }, ...parts);
        };

        const renderNotesTab = (): any => {
          const branches = snap ? listBranches(snap) : [];
          const near = snap ? snap.line.slice(Math.max(0, snap.moveNumber - 5), Math.min(snap.line.length, snap.moveNumber + 10)) : [];
          return h('div', { style: { paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 10 } },
            h('div', { style: glassCard },
              h('strong', { style: { fontSize: 13, display: 'block', marginBottom: 6 } }, `棋谱树（${Math.max(0, (snap?.line.length ?? 1) - 1)} 手）`),
              h('div', { style: { display: 'flex', flexDirection: 'column', gap: 3, maxHeight: 220, overflowY: 'auto' } },
                ...near.map((nd) => h('button', {
                  key: nd.id, type: 'button', onClick: () => navigation.select(nd.id),
                  style: {
                    textAlign: 'left', padding: '4px 7px', borderRadius: 5, fontSize: 11, cursor: 'pointer',
                    border: nd.id === snap?.currentId ? `1px solid ${THEME_TOKENS.accent}` : '1px solid transparent',
                    background: nd.id === snap?.currentId ? THEME_TOKENS.accentBg : 'rgba(2,6,23,0.35)',
                    color: nd.id === snap?.currentId ? THEME_TOKENS.accentBright : 'inherit',
                  },
                }, nd.moveNumber === 0 ? '开局（第 0 手）' : `第 ${nd.moveNumber} 手 · ${nd.move?.color === 'W' ? '白' : '黑'}`)))),
            h('div', { style: glassCard },
              h('strong', { style: { fontSize: 13, display: 'block', marginBottom: 6 } }, '当前节点注释'),
              h('div', { style: { fontSize: 13, opacity: 0.8, lineHeight: 1.5 } }, snap?.comment ? snap.comment : '当前手暂无棋谱注释。')),
            h('div', { style: glassCard },
              h('strong', { style: { fontSize: 13, display: 'block', marginBottom: 6 } }, `主干与分支（${branches.length}）`),
              h('div', { style: { fontSize: 12, opacity: 0.72, marginBottom: 8 } },
                branches.length > 0 ? '第一子链为主干；点击分支进入，点击「主线」把它提升为主干。' : '当前棋谱没有分支。'),
              branches.length > 0
                ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
                    ...branches.map((b) => h('div', { key: b.nodeId, style: { display: 'flex', gap: 4 } },
                      h('button', {
                        type: 'button', onClick: () => navigation.select(b.nodeId),
                        style: { ...miniButton, flex: 1, minHeight: 32, textAlign: 'left', fontSize: 11 },
                      }, `${b.name ?? '分支'} · 第 ${b.anchorMoveNumber} 手后 · ${b.move ? pointToGtp(b.move.point, snap!.size) : '?'} · ${b.length} 手`),
                      h('button', {
                        type: 'button', onClick: () => void promoteVariation(b.nodeId),
                        style: { ...miniButton, minHeight: 32, padding: '0 7px', fontSize: 11 },
                      }, '主线'))))
                : null,
              h('button', { type: 'button', style: { ...miniButton, marginTop: 8 }, onClick: returnToTrunk }, '回到最近主干')));
        };

        const renderReviewPage = () => {
          if (error) {
            return h('div', { style: { ...glassCard, borderColor: 'rgba(224,93,93,0.5)', color: '#ffb4a8', fontSize: 13 } }, `连接宿主失败：${error}`);
          }
          if (!snap) {
            return h('div', { style: { ...glassCard, padding: 24, opacity: 0.75, fontSize: 13 } }, '正在连接棋局…');
          }
          const treeNodes = snap.line.slice(Math.max(0, snap.moveNumber - 6), Math.min(snap.line.length, snap.moveNumber + 8));
          const leftTreePanel = isDesktop
            ? h('div', { style: { ...glassCard, display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 680, overflowY: 'auto' } },
                h('strong', { style: { fontSize: 13, color: THEME_TOKENS.accentBright } }, `棋谱树（${Math.max(0, snap.line.length - 1)} 手）`),
                h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
                  ...treeNodes.map((nd) => {
                    const active = nd.id === snap.currentId;
                    return h('button', {
                      key: nd.id, type: 'button', onClick: () => navigation.select(nd.id),
                      style: {
                        textAlign: 'left', padding: '5px 8px', borderRadius: 6, fontSize: 12, cursor: 'pointer',
                        border: active ? `1px solid ${THEME_TOKENS.accent}` : '1px solid transparent',
                        background: active ? THEME_TOKENS.accentBg : 'rgba(2,6,23,0.35)',
                        color: active ? THEME_TOKENS.accentBright : 'inherit',
                      },
                    }, nd.moveNumber === 0 ? '开局（第 0 手）' : `第 ${nd.moveNumber} 手 · ${nd.move?.color === 'W' ? '白' : '黑'}`);
                  })),
                snap.variations.length > 0
                  ? h('div', { style: { borderTop: THEME_TOKENS.borderSubtle, paddingTop: 8, marginTop: 4 } },
                      h('div', { style: { fontSize: 12, opacity: 0.72, marginBottom: 4 } }, '后续分支'),
                      ...snap.variations.map((v, idx) => h('div', { key: v.id, style: { display: 'flex', gap: 4, marginBottom: 4 } },
                        h('button', {
                          type: 'button', onClick: () => navigation.select(v.id),
                          style: { ...miniButton, flex: 1, minHeight: 32, textAlign: 'left', fontSize: 11 },
                        }, v.name || `分支 ${String.fromCharCode(65 + idx)}`),
                        h('button', {
                          type: 'button', title: '设为主线',
                          onClick: () => void promoteVariation(v.id),
                          style: { ...miniButton, minHeight: 32, padding: '0 7px', fontSize: 11 },
                        }, '主线'))))
                  : null)
            : null;

          const players = resolvePlayers(snap.info, matchMeta);
          const totalMoves = Math.max(0, snap.line.length - 1);
          const endedByTwoPasses = snap.line.length >= 2 && snap.line.slice(-2).every((entry) => entry.move !== null && entry.move.point === null);
          const resultText = matchMeta.result || (endedByTwoPasses ? '终局（连续虚着）' : formatSgfResult(snap.info.result || snap.info.extra?.RE?.[0], totalMoves));
          const ruleTitle = displayRulesLabel(snap.info);
          const resolution = snap.info.ruleResolution;
          const isChineseStd = ruleTitle === '中国规则（2002）' && snap.info.komi === 7.5 && snap.info.handicap < 2 && resolution?.handicapKind !== 'sen' && !resolution?.manualKomi;
          const handicapOrSen = snap.info.handicap >= 2
            ? `让 ${snap.info.handicap} 子 · ${snap.nextPlayer === 'W' ? '白先' : '黑先'}`
            : (resolution?.handicapKind === 'sen' ? '让先' : '');
          const komiText = resolution?.manualKomi
            ? `自定义贴目 · ${snap.info.komi} 目`
            : (isChineseStd ? `贴 ${snap.info.komi} 目（3¾ 子）` : `贴 ${snap.info.komi} 目`);
          const metaSub = [
            ruleTitle,
            handicapOrSen,
            komiText,
            snap.info.date ? snap.info.date.trim() : '',
          ].filter(Boolean).join(' · ');
          const ruleWarnings = resolution?.warnings ?? [];
          const matchHeader = h('div', { style: { ...glassCard, display: 'flex', flexDirection: 'column', gap: 6, padding: '7px 10px', fontSize: 12 } },
            h('div', { style: { display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 8 } },
              h('div', { style: { minWidth: 0 } },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
                  stoneDot('B'),
                  h('span', { style: { fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, players.black)),
                h('div', { style: { fontSize: 10, opacity: 0.72 } }, formatRankAndCaptures(snap.info.rankBlack || snap.info.extra?.BR?.[0], snap.captures.B))),
              h('div', { style: { textAlign: 'center', fontSize: 11, opacity: 0.88 } },
                h('div', { style: { fontWeight: 600, color: THEME_TOKENS.accentBright, display: 'inline-flex', alignItems: 'center', gap: 4 } },
                  resultText,
                  h('button', {
                    type: 'button',
                    title: '编辑对局双方与结果',
                    onClick: () => {
                      setEditBlack(players.black === '黑方' ? '' : players.black);
                      setEditWhite(players.white === '白方' ? '' : players.white);
                      setEditResult(resultText === '对局结果未标' || resultText === '进行中' ? '' : resultText);
                      setEditingRules(false);
                      setEditingMatch((v) => !v);
                    },
                    style: { border: 0, background: 'transparent', color: 'inherit', opacity: 0.7, cursor: 'pointer', fontSize: 11, padding: '0 2px' },
                  }, '✎'),
                  h('button', {
                    type: 'button',
                    title: '快速切换围棋规则与贴目',
                    onClick: () => { setEditingMatch(false); setEditingRules((v) => !v); },
                    style: { border: THEME_TOKENS.border, borderRadius: 6, background: editingRules ? 'rgba(56,189,248,0.18)' : 'transparent', color: 'inherit', opacity: 0.85, cursor: 'pointer', fontSize: 10, padding: '1px 5px', marginLeft: 2 },
                  }, '规则')),
                h('div', { style: { fontSize: 10, opacity: 0.78 } }, metaSub)),
              h('div', { style: { textAlign: 'right', minWidth: 0 } },
                h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6, minWidth: 0 } },
                  h('span', { style: { fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, players.white),
                  stoneDot('W')),
                h('div', { style: { fontSize: 10, opacity: 0.72 } }, formatRankAndCaptures(snap.info.rankWhite || snap.info.extra?.WR?.[0], snap.captures.W)))),
            editingMatch
              ? h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', paddingTop: 4, borderTop: THEME_TOKENS.borderSubtle } },
                  h('input', {
                    value: editBlack, placeholder: '黑方昵称',
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setEditBlack(e.target.value),
                    style: { flex: '1 1 85px', minHeight: 32, borderRadius: 6, border: THEME_TOKENS.border, background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 8px', fontSize: 11 },
                  }),
                  h('input', {
                    value: editWhite, placeholder: '白方昵称',
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setEditWhite(e.target.value),
                    style: { flex: '1 1 85px', minHeight: 32, borderRadius: 6, border: THEME_TOKENS.border, background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 8px', fontSize: 11 },
                  }),
                  h('input', {
                    value: editResult, placeholder: '结果（如 黑中盘胜）',
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setEditResult(e.target.value),
                    style: { flex: '1 1 110px', minHeight: 32, borderRadius: 6, border: THEME_TOKENS.border, background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 8px', fontSize: 11 },
                  }),
                  h('button', {
                    type: 'button', style: { ...primaryButton, minHeight: 32, padding: '0 10px', fontSize: 11 },
                    onClick: () => {
                      setMatchMeta((prev) => ({ ...prev, black: editBlack.trim() || undefined, white: editWhite.trim() || undefined, result: editResult.trim() || undefined }));
                      setEditingMatch(false);
                    },
                  }, '确定'))
              : null,
            ruleWarnings.length > 0
              ? h('div', { style: { fontSize: 10, color: '#fde68a', textAlign: 'center', opacity: 0.9 } }, ruleWarnings.join('；'))
              : null,
            editingRules
              ? h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', paddingTop: 4, borderTop: THEME_TOKENS.borderSubtle } },
                  ...SETTINGS_PRESETS.map((preset) => {
                    const active = snap.info.rules.trim().toLowerCase() === preset.rules && snap.info.komi === preset.komi && !resolution?.manualKomi;
                    return h('button', {
                      key: preset.id,
                      type: 'button',
                      style: { ...(active ? primaryButton : miniButton), minHeight: 28, padding: '0 9px', fontSize: 11 },
                      onClick: () => void applySettings({ komi: preset.komi, rules: preset.rules, manualKomi: false }),
                    }, preset.label);
                  }),
                  h('input', {
                    value: komiDraft,
                    inputMode: 'decimal',
                    'aria-label': '自定义贴目',
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setKomiDraft(e.target.value); setManualKomiDraft(true); setDirty(true); },
                    style: { width: 58, minHeight: 28, borderRadius: 6, border: THEME_TOKENS.border, background: 'rgba(2,6,23,0.55)', color: 'inherit', textAlign: 'center', fontSize: 11 },
                  }),
                  h('button', {
                    type: 'button',
                    style: { ...primaryButton, minHeight: 28, padding: '0 9px', fontSize: 11 },
                    onClick: () => void applySettings({ manualKomi: true }),
                  }, '应用贴目'),
                  h('button', {
                    type: 'button',
                    style: { ...miniButton, minHeight: 28, padding: '0 9px', fontSize: 11, marginLeft: 'auto' },
                    onClick: () => { setEditingRules(false); setPage('mine'); },
                  }, '全部设置…'))
              : null);

          return h('div', {
            style: isDesktop
              ? { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 390px', gap: 14, alignItems: 'start' }
              : { display: 'flex', flexDirection: 'column', gap: 10 },
          },
          // 棋盘主舞台
          h('div', { style: { minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 } },
            matchHeader,
            h('div', { style: { display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' } },
              ...MODES.map((m) => h('button', {
                key: m, type: 'button', onClick: () => { setMode(m); setMessage(''); },
                'aria-pressed': m === mode,
                style: m === mode ? primaryButton : miniButton,
              }, MODE_LABELS[m])),
              h('span', { style: { flex: 1 } }),
              (() => {
                const pvLen = previewPv?.length
                  ? previewPv.length
                  : (pvIndex !== null && evaluation?.candidates[pvIndex]?.pv.length ? evaluation.candidates[pvIndex]!.pv.length : 0);
                return h('span', { style: { fontSize: 12, opacity: 0.78 } }, pvLen > 0 ? `变化图 ${pvLen} 手` : `${snap.moveNumber}/${Math.max(0, snap.line.length - 1)} 手 · ${turn}方`);
              })(),
              isDesktop ? h('span', { style: { fontSize: 10, opacity: 0.52, marginLeft: 4 }, title: '快捷键：左右键翻谱，Home/End 首末手' }, '←/→ 翻谱') : null),

            (() => {
              const territoryInfo = board?.territory;
              return h(React.Fragment, null,
                h('div', {
                  className: 'gosoul-board',
                  onClick: playAt,
                  style: { width: '100%', maxWidth: isDesktop ? 720 : 560, margin: '0 auto', background: '#d8b46a', borderRadius: 8, padding: 6, boxSizing: 'border-box', boxShadow: '0 8px 24px rgba(0,0,0,0.35)' },
                  dangerouslySetInnerHTML: board?.markup,
                }),
                showTerritory
                  ? (territoryInfo
                      ? h('div', { style: { ...glassCard, display: 'grid', gridTemplateColumns: '1fr auto', alignItems: 'center', gap: 10, padding: '8px 10px', fontSize: 12 } },
                          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 3 } },
                            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } }, stoneDot('B'), `${players.black} · ${territoryInfo.blackScore} 目 · 死白 ${territoryInfo.deadWhite} / 提 ${snap.captures.B}`),
                            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } }, stoneDot('W'), `${players.white} · ${territoryInfo.whiteScore} 目 · 死黑 ${territoryInfo.deadBlack} / 提 ${snap.captures.W}`)),
                          h('div', { style: { textAlign: 'right' } },
                            h('div', { style: { fontWeight: 700, color: THEME_TOKENS.accentBright } }, `${territoryInfo.lead >= 0 ? '黑' : '白'}领先 ${Math.abs(territoryInfo.lead).toFixed(1)} 目`),
                            h('div', { style: { fontSize: 10, opacity: 0.72 } }, `${territoryInfo.scoringMode === 'area' ? '中国数子' : '日韩数目（空+提+死，不计公气）'} · 黑贴 ${snap.info.komi} 目${territoryInfo.scoringMode === 'area' && territoryInfo.neutralPoints ? ` · 公气 ${territoryInfo.neutralPoints}（各半）` : ''}`),
                            h('div', { style: { fontSize: 9, opacity: 0.58, marginTop: 2 } }, '基于领地阈值启发式，非裁判终局数子')))
                      : h('div', { style: { ...glassCard, padding: '7px 10px', fontSize: 12, color: '#fde68a' } }, '形势判断已开启：当前局面尚未分析，请点击下方「分析当前」生成领地与死子判定。'))
                  : null,
                h('div', { style: { ...glassCard, display: 'flex', alignItems: 'center', gap: 7, padding: '8px 10px' } },
                  h('span', { style: { fontSize: 12, fontWeight: 600, opacity: 0.85, flexShrink: 0 } }, '全局'),
                  h('input', {
                    type: 'range', min: 0, max: totalMoves, value: dragTurn ?? snap.moveNumber, disabled: totalMoves === 0,
                    onPointerDown: () => navigation.begin(),
                    onPointerUp: flushJump,
                    onLostPointerCapture: flushJump,
                    onBlur: () => { if (navigation.dragging) flushJump(); },
                    onPointerCancel: cancelNavigation,
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void jumpToTurn(Number(e.target.value)),
                    style: { flex: 1, minWidth: 70, accentColor: THEME_TOKENS.accent, cursor: 'pointer' },
                  }),
                  (() => {
                    const pvLen = previewPv?.length
                      ? previewPv.length
                      : (pvIndex !== null && evaluation?.candidates[pvIndex]?.pv.length ? evaluation.candidates[pvIndex]!.pv.length : 0);
                    return h('span', { style: { fontSize: 11, opacity: 0.85, flexShrink: 0, fontVariantNumeric: 'tabular-nums' } }, pvLen > 0 ? `变化 ${pvLen} 手` : `第${snap.moveNumber}/${totalMoves}手`);
                  })(),
                  h('button', {
                    type: 'button', onClick: () => navigate('prev'), disabled: snap.moveNumber <= 0, 'aria-label': '上一手',
                    style: { width: 28, height: 28, borderRadius: 14, border: THEME_TOKENS.border, background: 'rgba(2,6,23,0.45)', color: THEME_TOKENS.accentBright, cursor: 'pointer', flexShrink: 0, fontSize: 15, lineHeight: '26px', padding: 0 },
                  }, '‹'),
                  h('button', {
                    type: 'button', onClick: () => navigate('next'), disabled: snap.moveNumber >= totalMoves, 'aria-label': '下一手',
                    style: { width: 28, height: 28, borderRadius: 14, border: THEME_TOKENS.border, background: 'rgba(2,6,23,0.45)', color: THEME_TOKENS.accentBright, cursor: 'pointer', flexShrink: 0, fontSize: 15, lineHeight: '26px', padding: 0 },
                  }, '›'),
                  h('button', {
                    type: 'button',
                    'aria-pressed': showTerritory,
                    onClick: () => setShowTerritory((v) => !v),
                    style: {
                      minHeight: 28, padding: '0 9px', borderRadius: 7, cursor: 'pointer', fontSize: 11, flexShrink: 0,
                      border: showTerritory ? `1px solid ${THEME_TOKENS.accent}` : THEME_TOKENS.border,
                      background: showTerritory ? THEME_TOKENS.accentBg : 'rgba(2,6,23,0.45)',
                      color: showTerritory ? THEME_TOKENS.accentBright : 'inherit',
                      fontWeight: showTerritory ? 600 : 400,
                    },
                  }, '形势'),
                  quality ? h('span', { style: { fontSize: 11, color: quality.color, fontWeight: 600, flexShrink: 0 } }, `${quality.label}${quality.kind === 'best' ? '' : ` · -${quality.loss.toFixed(1)}`}`) : null));
            })(),

            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
              h('button', { type: 'button', onClick: () => void newGame(), style: miniButton }, '新建棋局'),
              h('button', { type: 'button', onClick: () => void exportSgfFile(), style: miniButton }, '导出 SGF'),
              h('button', {
                type: 'button',
                onClick: () => {
                  const defaultName = matchMeta.title || `${players.black} vs ${players.white}`;
                  setSaveNameDraft(defaultName);
                  setSavePromptOpen((v) => !v);
                },
                style: primaryButton,
              }, '保存棋谱')),
            savePromptOpen
              ? h('div', { style: { ...glassCard, display: 'flex', gap: 6, alignItems: 'center', padding: 8 } },
                  h('input', {
                    value: saveNameDraft,
                    placeholder: '输入自定义棋谱昵称…',
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setSaveNameDraft(e.target.value),
                    style: { flex: 1, minHeight: 36, borderRadius: 7, border: `1px solid ${THEME_TOKENS.accent}`, background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 10px', fontSize: 12 },
                  }),
                  h('button', { type: 'button', onClick: () => void saveToLibrary(saveNameDraft), style: { ...primaryButton, minHeight: 36, fontSize: 12 } }, '确认保存'),
                  h('button', { type: 'button', onClick: () => setSavePromptOpen(false), style: { ...miniButton, minHeight: 36, fontSize: 12 } }, '取消'))
              : null),

          // 右侧 / 下方控制台
          h('div', { style: { display: 'flex', flexDirection: 'column', minWidth: 0, gap: 8 } },
            isDesktop ? h('div', { style: { ...glassCard, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, padding: 8, fontSize: 11 } },
              h('div', null,
                h('div', { style: { fontSize: 10, opacity: 0.55, marginBottom: 3 } }, '规则 / 贴目'),
                h('div', { style: { fontWeight: 600 } }, `${rulesLabel(snap.info.rules)} · 贴 ${snap.info.komi} 目`)),
              h('div', null,
                h('div', { style: { fontSize: 10, opacity: 0.55, marginBottom: 3 } }, '引擎状态'),
                h('div', { style: { fontWeight: 600 } }, `${ENGINE_LABEL[engineState]}${evaluation ? ` · ${evaluation.visits} visits` : ''}`))) : null,
            h('div', { style: { display: 'flex', borderBottom: THEME_TOKENS.border } },
              subTabBtn('analysis', '推荐', reviewTab, setReviewTab),
              subTabBtn('report', '复盘报告', reviewTab, setReviewTab),
              subTabBtn('notes', '笔记与分支', reviewTab, setReviewTab),
              subTabBtn('commentary', 'AI 讲解', reviewTab, setReviewTab)),
            reviewTab === 'analysis'
              ? renderAnalysisTab()
              : reviewTab === 'report'
                ? h(ReviewReportPanel, {
                    React, h, evidenceStale: !!reportResult?.analysisKey && reportResult.analysisKey !== analysisKey, result: reportResult, currentRevision: analysisRevision, currentTurn: snap.moveNumber,
                    loading: reportLoading, progressText: reportProgress, error: reportError,
                    phase: reportPhase, onPhaseChange: setReportPhase,
                    onGenerate: () => void generateReport(),
                    onFullScanAndReport: () => void fullScanAndReport(),
                    onCancel: () => void cancelReport(),
                    onJumpToTurn: jumpToTurn,
                    buttonStyle: miniButton,
                    primaryButtonStyle: primaryButton,
                  })
                : reviewTab === 'notes'
                  ? renderNotesTab()
                  : h(CommentaryPanel, {
                      React, h,
                      currentNodeId: snap.currentId,
                      lastNodeId: snap.line[snap.line.length - 1]?.id ?? snap.currentId,
                      currentTurn: snap.moveNumber,
                      currentRevision: analysisRevision,
                      ...(gameRef.current?.stamp?.docEpoch !== undefined ? { docEpoch: gameRef.current.stamp.docEpoch } : {}),
                      bootId: gameRef.current?.stamp?.bootId,
                      analysisKey,
                      explanationContext: JSON.stringify(['game-v1', 'zh', 8, engine?.explanationGeneration,
                        engine?.model, engine?.backend, engine?.version, engine?.live]),
                      report: reportResult ? { report: reportResult.report, analysisKey: reportResult.analysisKey, targetNodeId: reportResult.targetNodeId } : null,
                      onCall: (type: string, payload?: unknown) => rpcRef.current!.call(type, payload),
                      onJumpToTurn: jumpToTurn,
                      onPreviewPv: setPreviewPv,
                      progress: reportProgress,
                    })));
        };

        const renderActivePage = () => {
          if (page === 'home') {
            return h(HomePage, {
              h, snap,
              displayPlayers: snap ? resolvePlayers(snap.info, matchMeta) : undefined,
              engine, deployStatus: deploy,
              recentReport: reportResult ? { payload: reportResult.payload, gameId: reportResult.report.gameId } : null,
              libraryCount: libEntries.length,
              onGoReview: () => setPage('review'),
              onGoLibrary: () => setPage('library'),
              onGoMine: () => setPage('mine'),
              onNewGame: () => void newGame(),
              onGoTsumego: () => setPage('tsumego'),
            });
          }
          if (page === 'library') {
            return h(LibraryPage, {
              React, h, entries: libEntries, aliases: libAliases, busyId: libBusy,
              query: libQuery, sourceFilter: libSource, sortBy: libSort,
              onQueryChange: setLibQuery, onSourceFilterChange: setLibSource, onSortByChange: setLibSort,
              onRefresh: () => void refreshLibrary(),
              onImportClick: () => fileRef.current?.click(),
              onImportUrl: importLibraryUrl,
              onCancelImport: cancelLibraryImport,
              onOpen: (id, name) => void openFromLibrary(id, name),
              onRename: renameLibraryEntry,
              onDelete: (id, name) => void deleteFromLibrary(id, name),
            });
          }
          if (page === 'mine') {
            return h(MinePage, {
              React, h, engine, deploy, deployBusy, uiMode, komiDraft, rulesDraft, manualKomi: manualKomiDraft, dirty,
              onLlmCall: (type: string, payload?: unknown) => rpcRef.current!.call(type, payload),
              onKomiChange: (v) => { setKomiDraft(v); setManualKomiDraft(true); setDirty(true); },
              onRulesChange: (v) => {
                setRulesDraft(v);
                setKomiDraft(nextKomiOnRuleSwitch({ nextRules: v, currentKomiDraft: komiDraft, manualKomi: manualKomiDraft }));
                setDirty(true);
              },
              onPresetSelect: (preset) => {
                setKomiDraft(String(preset.komi));
                setRulesDraft(preset.rules);
                setManualKomiDraft(false);
                setDirty(true);
              },
              onApplyRules: () => void applySettings(),
              onResetRules: () => {
                if (snap) {
                  setKomiDraft(String(snap.info.komi));
                  setRulesDraft(snap.info.rules);
                  setManualKomiDraft(Boolean(snap.info.ruleResolution?.manualKomi));
                }
                setDirty(false);
                setMessage('');
              },
              onEngineAction: engineAction,
              onDeployInstall: () => void installDeploy(),
              onRefreshDeploy: () => void refreshDeploy(),
              onUiModeChange: switchUiMode,
            });
          }
          if (page === 'tsumego') {
            return h(TsumegoPage, { React, h, callRpc: <T,>(type: string, payload?: unknown) => rpcRef.current!.call<T>(type, payload) });
          }
          return renderReviewPage();
        };

        return h('div', {
          className: 'gosoul-main',
          style: {
            height: '100%', overflowX: 'hidden', overflowY: 'auto', boxSizing: 'border-box',
            padding: isDesktop ? '14px 16px 24px' : 'max(48px, env(safe-area-inset-top, 48px)) 12px 84px',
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

        h('input', {
          ref: fileRef, type: 'file', accept: '.sgf,application/x-go-sgf,text/plain', style: { display: 'none' },
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
            const file = e.target.files?.[0];
            if (file) void importSgf(file);
            e.target.value = '';
          },
        }),

        h('div', { style: { maxWidth: isDesktop ? 1240 : 720, margin: '0 auto' } },
          // 顶栏（避让 DSH 顶部挂件 + 引擎状态 + 主干占位 + 关闭 ×）
          h('div', { style: { ...glassCard, display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, padding: '8px 12px' } },
            h('span', { style: { width: 24, height: 24, display: 'inline-flex', color: THEME_TOKENS.accent, flexShrink: 0 } }, h(SidebarIcon, { size: 24 })),
            h('div', { style: { display: 'flex', flexDirection: 'column', lineHeight: 1.15 } },
              h('strong', { style: { fontSize: 15, letterSpacing: '.04em' } }, '棋魂'),
              h('span', { style: { fontSize: 10, opacity: 0.6 } }, 'GoSoul')),
            snap ? h('button', {
              type: 'button',
              onClick: () => { returnToTrunk(); setPage('review'); },
              style: { marginLeft: 6, padding: '3px 8px', borderRadius: 99, fontSize: 11, cursor: 'pointer', border: THEME_TOKENS.border, background: 'rgba(2,6,23,0.4)', color: '#cbd5e1' },
            }, isBranchRoute(snap) ? '研究中 · 回到主干' : (hasVariations ? '含分支 · 主干' : '主干')) : null,
            h('span', { style: { flex: 1 } }),
            h('span', { title: engine?.error ?? engineState, style: { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, opacity: 0.85 } },
              h('i', { style: { width: 8, height: 8, borderRadius: 4, background: ENGINE_TONE[engineState] } }),
              ENGINE_LABEL[engineState]),
            h('button', {
              type: 'button', onClick: props.onClose, 'aria-label': '关闭棋魂工作台',
              style: { width: 34, height: 34, borderRadius: 17, border: THEME_TOKENS.border, background: 'rgba(2,6,23,0.45)', color: 'inherit', cursor: 'pointer', flexShrink: 0 },
            }, '×')),

          message ? h('div', { style: { marginBottom: 10, padding: '7px 10px', borderRadius: 8, background: 'rgba(232,196,121,0.14)', border: '1px solid rgba(232,196,121,0.35)', fontSize: 12, color: '#fde68a' } }, message) : null,

          isDesktop
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
                // 桌面端顶部横向导航
                h('div', { style: { ...glassCard, display: 'flex', alignItems: 'center', gap: 6, padding: 6, position: 'sticky', top: 10, zIndex: 8 } },
                  ...NAV_ITEMS.map((item) => h('button', {
                    key: item.id, type: 'button', onClick: () => setPage(item.id),
                    style: {
                      ...(page === item.id ? primaryButton : miniButton),
                      flex: 1, minHeight: 34, textAlign: 'center',
                    },
                  }, item.label))),
                h('div', { style: { minWidth: 0 } }, renderActivePage()))
            : renderActivePage()),

        // 移动端底部 4-Tab 玻璃导航栏
        !isDesktop
          ? h('div', {
              style: {
                position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 20,
                display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 4, padding: '6px 10px calc(6px + env(safe-area-inset-bottom, 0px))',
                background: THEME_TOKENS.bgNav, backdropFilter: 'blur(14px)', borderTop: THEME_TOKENS.border,
              },
            }, ...NAV_ITEMS.map((item) => h('button', {
              key: item.id, type: 'button', onClick: () => setPage(item.id),
              style: {
                minHeight: 42, borderRadius: 8, border: 0, cursor: 'pointer', fontSize: 13,
                background: page === item.id ? 'rgba(232,196,121,0.18)' : 'transparent',
                color: page === item.id ? THEME_TOKENS.accent : 'rgba(230,237,243,0.78)',
                fontWeight: page === item.id ? 600 : 400,
              },
            }, item.label)))
          : null);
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
