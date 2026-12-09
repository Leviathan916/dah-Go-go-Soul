import type { CommentaryDepth, CommentaryResult, CommentaryTask, EvidenceValidationResult } from '@gosoul/commentary';
import { TaskStore } from '@gosoul/board-ui';
import type { ReviewUiReportPayload } from '@gosoul/evaluator';
import { THEME_TOKENS, glassCard, miniButton, primaryButton } from './ui-theme';

export interface CommentaryPanelProps {
  React: typeof import('react');
  h: typeof import('react').createElement;
  currentNodeId: string;
  lastNodeId?: string;
  currentTurn: number;
  currentRevision: number;
  docEpoch?: number;
  report: {
    report: ReviewUiReportPayload['report'];
  } | null;
  onCall: (type: string, payload?: unknown) => Promise<unknown>;
  onJumpToTurn: (turn: number) => void;
  onPreviewPv?: (pv: string[] | null) => void;
  progress?: string;
}

interface ExplainResult {
  task: CommentaryTask;
  result?: CommentaryResult;
  validation: EvidenceValidationResult;
  error?: string;
}

interface GameResult {
  moves: ExplainResult[];
}

// 模块级：面板因切 Tab 卸载时，整盘任务继续跑，切回来直接复用结果。
const gameTaskStore = new TaskStore<GameResult>();

const fmt = (n: number, d = 1): string => Number(n).toFixed(d).replace(/\.0$/, '');

export function CommentaryPanel(props: CommentaryPanelProps) {
  const { React, h, report, onCall, onJumpToTurn } = props;
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [single, setSingle] = React.useState<ExplainResult | null>(null);
  const [game, setGame] = React.useState<GameResult | null>(null);
  const [question, setQuestion] = React.useState('');
  const [answer, setAnswer] = React.useState('');
  const [pvMode, setPvMode] = React.useState<'actual' | 'ai'>('actual');
  const [title, setTitle] = React.useState('');
  const [gameNote, setGameNote] = React.useState('');
  const [depth, setDepth] = React.useState<CommentaryDepth>('amateur_dan');
  const seq = React.useRef(0);
  const gameKey = `${props.docEpoch ?? 0}:${props.currentNodeId}:${props.currentRevision}:${report ? 'report' : 'auto'}`;
  const [gameTask, setGameTask] = React.useState(() => gameTaskStore.getState(gameKey));
  React.useEffect(() => {
    setGameTask(gameTaskStore.getState(gameKey));
    return gameTaskStore.subscribe(() => setGameTask(gameTaskStore.getState(gameKey)));
  }, [gameKey]);
  React.useEffect(() => {
    if (gameTask.status === 'running') {
      setLoading(true);
      setGameNote('');
      setTitle('分析全局问题手 · 任务进行中…');
    } else if (gameTask.status === 'success' && gameTask.result) {
      setGame(gameTask.result);
      setTitle(`分析全局问题手 · ${gameTask.result.moves.length} 手`);
      setLoading(false);
    } else if (gameTask.status === 'error' && gameTask.error) {
      setError(gameTask.error.message);
      setLoading(false);
    }
  }, [gameTask]);
  React.useEffect(() => () => props.onPreviewPv?.(null), []);

  const start = (): number => { const n = ++seq.current; setLoading(true); setError(''); return n; };
  const finish = (n: number): boolean => { if (seq.current !== n) return false; setLoading(false); return true; };

  const explainCurrent = async (): Promise<void> => {
    const n = start();
    try {
      const res = await onCall('commentaryExplainMove', {
        nodeId: props.currentNodeId,
        ...(props.docEpoch !== undefined ? { docEpoch: props.docEpoch } : {}),
        depth,
      }) as ExplainResult;
      if (!finish(n)) return;
      setSingle(res);
      setAnswer('');
      setPvMode('actual');
      props.onPreviewPv?.(null);
      setTitle(`当前手 · 第 ${res.task.evidence.moveNumber} 手`);
    } catch (e) {
      if (!finish(n)) return;
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const explainGame = async (): Promise<void> => {
    const n = start();
    setGameNote('');
    setTitle('分析全局问题手 · 正在准备复盘报告…');
    try {
      let evaluatedCount = 0;
      let totalCount = 0;
      const state = await gameTaskStore.start(gameKey, async () => {
        const targetNodeId = props.lastNodeId ?? props.currentNodeId;
        const reportPayload = report ?? await onCall('reviewReport', { targetNodeId }) as { report?: ReviewUiReportPayload['report'] };
        const targetReport = report?.report ?? reportPayload?.report;
        if (!targetReport) throw new Error('没有生成可用的复盘报告');
        evaluatedCount = targetReport.byPhase.all.black.validMoves + targetReport.byPhase.all.white.validMoves;
        totalCount = targetReport.provenance.totalMoves;
        return await onCall('commentaryExplainGame', {
          report: targetReport,
          ...(props.docEpoch !== undefined ? { docEpoch: props.docEpoch } : {}),
          maxKeyMoves: 8,
        }) as GameResult;
      });
      if (!finish(n)) return;
      if (state.status === 'success' && state.result) {
        setGame(state.result);
        setSingle(null);
        setPvMode('actual');
        props.onPreviewPv?.(null);
        setTitle(`分析全局问题手 · ${state.result.moves.length} 手`);
        if (state.result.moves.length === 0) {
          setGameNote(totalCount > 0 && evaluatedCount < Math.max(2, Math.floor(totalCount * 0.5))
            ? `当前仅 ${evaluatedCount}/${totalCount} 手具备有效评估，请先前往「复盘报告」执行「全盘扫描并生成」。`
            : '本局未发现明显问题手（恶手 / 俗手 / 疑问手）。');
        }
      } else if (state.status === 'error') {
        setError(state.error?.message ?? '分析全局问题手失败');
      }
    } catch (e) {
      if (!finish(n)) return;
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const cancel = (): void => { seq.current++; gameTaskStore.cancel(gameKey); setLoading(false); setError('已取消当前等待'); };

  const ask = async (): Promise<void> => {
    if (!single || !question.trim()) return;
    const n = start();
    try {
      const res = await onCall('commentaryFollowUp', {
        nodeId: single.task.evidence.nodeId,
        analysisRevision: single.task.evidence.analysisRevision,
        ...(single.task.evidence.docEpoch !== undefined ? { docEpoch: single.task.evidence.docEpoch } : {}),
        priorSummary: [...single.task.facts, ...(single.result ? [single.result.explanation.observation] : [])].join('\n'),
        question: question.trim(),
      }) as { answer: string };
      if (!finish(n)) return;
      setAnswer(res.answer);
    } catch (e) {
      if (!finish(n)) return;
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const apply = async (): Promise<void> => {
    if (!single) return;
    const gtp = single.result?.recommendedMove ?? single.task.evidence.recommendedMoveGtp;
    if (!gtp) { setError('当前讲解没有可写入的推荐着法。'); return; }
    if (typeof window !== 'undefined' && !window.confirm(`把 ${gtp} 的 AI 变化写入当前分支持续讨论？`)) return;
    const n = start();
    try {
      await onCall('commentaryApplyPv', {
        nodeId: single.task.evidence.nodeId,
        candidateGtp: gtp,
        analysisRevision: single.task.evidence.analysisRevision,
        ...(single.task.evidence.docEpoch !== undefined ? { docEpoch: single.task.evidence.docEpoch } : {}),
      });
      if (finish(n)) setError('已写入变化树。');
    } catch (e) {
      if (!finish(n)) return;
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const renderEvidence = (item: ExplainResult): any => {
    const ev = item.task.evidence;
    const recommended = item.result?.recommendedMove ?? ev.recommendedMoveGtp ?? undefined;
    const cand = (recommended ? ev.candidates.find((c) => c.gtp === recommended) : undefined) ?? ev.candidates[0];
    // 证据里的候选 PV 偶尔为空（引擎/补算截断）；先回退到 before 快照，再至少画推荐着法。
    const beforeCand = (recommended ? ev.before?.candidates.find((c) => c.gtp === recommended) : undefined) ?? ev.before?.candidates[0];
    const fallbackPv = cand?.pv?.length ? cand.pv : beforeCand?.pv?.length ? beforeCand.pv : recommended ? [recommended] : [];
    const pv = pvMode === 'ai' ? fallbackPv : [];
    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
      h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 11, opacity: 0.8 } },
        h('span', null, `第 ${ev.moveNumber} 手 · ${ev.player === 'B' ? '黑' : '白'} ${ev.actualMoveGtp}`),
        h('span', null, `置信度 ${item.task.confidence}`),
        h('span', null, `证据 ${item.validation.valid ? '通过' : '未通过'}`),
        item.error ? h('span', { style: { color: '#fbbf24' } }, item.error) : null),
      h('div', { style: { fontSize: 12, lineHeight: 1.6, whiteSpace: 'pre-wrap' } },
        (item.result ? [
          `观察：${item.result.explanation.observation}`,
          `棋理：${item.result.explanation.reasoning}`,
          `另选：${item.result.explanation.alternative}`,
          `要点：${item.result.explanation.teachingPoint}`,
        ] : item.task.facts).join('\n')),
      item.task.inferences.length > 0 ? h('div', { style: { fontSize: 11, opacity: 0.78 } }, `推论：${item.task.inferences.join(' ')}`) : null,
      item.task.limitations.length > 0 ? h('div', { style: { fontSize: 10, opacity: 0.6 } }, `局限：${item.task.limitations.join(' ')}`) : null,
      (() => {
        const hasPreviewPv = fallbackPv.length > 0;
        const canApplyPv = Boolean(recommended && cand?.pv?.length);
        return h('div', { style: { display: 'flex', gap: 5, flexWrap: 'wrap' } },
          h('button', { type: 'button', style: miniButton, onClick: () => onJumpToTurn(ev.moveNumber) }, '跳到这手'),
          h('button', {
            type: 'button', style: miniButton, disabled: !hasPreviewPv,
            title: hasPreviewPv ? undefined : '当前证据没有可用变化图',
            onClick: () => { const next = pvMode === 'actual' ? 'ai' : 'actual'; setPvMode(next); props.onPreviewPv?.(next === 'ai' ? (fallbackPv.length ? fallbackPv : null) : null); },
          }, pvMode === 'ai' ? '看实战' : '看 AI 变化'),
          pvMode === 'ai' ? h('span', { style: { fontSize: 11, opacity: 0.8 } }, pv.length ? pv.join(' → ') : '当前证据没有 PV') : null,
          h('button', {
            type: 'button', style: primaryButton, disabled: !canApplyPv,
            title: canApplyPv ? undefined : '当前证据没有可写入的推荐着法 PV',
            onClick: () => void apply(),
          }, '写入变化树'));
      })());
  };

  const SEVERITY_META: Record<string, { label: string; color: string }> = {
    BEST: { label: '好手', color: '#10b981' },
    INACCURACY: { label: '疑问手', color: '#f97316' },
    MISTAKE: { label: '俗手', color: '#eab308' },
    BLUNDER: { label: '恶手', color: '#ef4444' },
    INFO: { label: '信息', color: '#94a3b8' },
  };
  const renderCompact = (item: ExplainResult, idx: number): any => {
    const ev = item.task.evidence;
    const side = ev.player === 'B' ? '黑方' : '白方';
    const meta = SEVERITY_META[item.task.severity] ?? { label: item.task.severity, color: '#cbd5e1' };
    return h('button', {
      key: `${ev.nodeId}-${idx}`, type: 'button',
      onClick: () => { setSingle(item); setAnswer(''); setPvMode('actual'); props.onPreviewPv?.(null); setTitle(`第 ${ev.moveNumber} 手`); onJumpToTurn(ev.moveNumber); },
      style: {
        textAlign: 'left', padding: '7px 8px', borderRadius: 7,
        border: `1px solid ${THEME_TOKENS.border}`,
        borderLeft: `3px solid ${meta.color}`,
        background: 'rgba(2,6,23,0.35)', color: 'inherit', cursor: 'pointer', fontSize: 11,
      },
    },
    h('span', null, `${side}：第 ${ev.moveNumber} 手，基于 KataGo 算法标记为`),
    h('span', { style: { color: meta.color, fontWeight: 700 } }, meta.label));
  };

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
    h('div', { style: { ...glassCard, padding: 9, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
      h('button', { type: 'button', style: primaryButton, disabled: loading, onClick: () => void explainCurrent() }, loading ? '取证中…' : '讲解当前手'),
      h('button', { type: 'button', style: miniButton, disabled: loading, onClick: () => void explainGame() }, '查看全局问题手'),
      loading ? h('button', { type: 'button', style: miniButton, onClick: cancel }, '取消') : null,
      h('span', { style: { flex: 1 } }),
      h('select', { value: depth, onChange: (e: { target: { value: string } }) => setDepth(e.target.value as CommentaryDepth), style: { minHeight: 30, borderRadius: 6, border: THEME_TOKENS.border, background: 'rgba(2,6,23,0.5)', color: 'inherit', fontSize: 11 } },
        h('option', { value: 'beginner' }, '入门讲解'),
        h('option', { value: 'amateur_dan' }, '业余段位'),
        h('option', { value: 'advanced' }, '高水平棋理')),
      h('span', { style: { fontSize: 10, opacity: 0.55 } }, '异步 · 不阻塞分析')),
    title ? h('div', { style: { fontSize: 12, color: THEME_TOKENS.accent, fontWeight: 600 } }, title) : null,
    loading && props.progress ? h('div', { style: { fontSize: 11, opacity: 0.75 } }, props.progress) : null,
    error ? h('div', { style: { fontSize: 12, color: error.startsWith('已') ? '#86efac' : '#fca5a5' } }, error) : null,
    game && game.moves.length > 0 ? h('div', { style: { ...glassCard, padding: 8 } },
      h('div', { style: { fontSize: 11, opacity: 0.7, marginBottom: 5 } }, '分析全局问题手'),
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 180, overflowY: 'auto' } },
        ...game.moves.map((m, i) => renderCompact(m, i)))) : null,
    game && game.moves.length === 0 && gameNote ? h('div', { style: { ...glassCard, padding: 8, fontSize: 12, opacity: 0.8 } }, gameNote) : null,
    single ? h('div', { style: { ...glassCard, padding: 9 } }, renderEvidence(single)) : null,
    single ? h('div', { style: { ...glassCard, padding: 9, display: 'flex', flexDirection: 'column', gap: 6 } },
      h('div', { style: { fontSize: 11, opacity: 0.7 } }, '追问（只基于当前证据）'),
      h('div', { style: { display: 'flex', gap: 6 } },
        h('input', {
          value: question, placeholder: '例如：这手为什么不走一选？',
          onChange: (e: { target: { value: string } }) => setQuestion(e.target.value),
          onKeyDown: (e: { key: string }) => { if (e.key === 'Enter') void ask(); },
          style: { flex: 1, minHeight: 34, borderRadius: 7, border: THEME_TOKENS.border, background: 'rgba(2,6,23,0.45)', color: 'inherit', padding: '0 8px', fontSize: 12 },
        }),
        h('button', { type: 'button', style: miniButton, disabled: loading || !question.trim(), onClick: () => void ask() }, '追问')),
      answer ? h('div', { style: { fontSize: 12, opacity: 0.9, whiteSpace: 'pre-wrap' } }, answer) : null) : null,
    !single && !game ? h('div', { style: { fontSize: 12, opacity: 0.65, lineHeight: 1.6 } },
      '先跑当前手或查看全局问题手。无 LLM 配置时也会显示真实证据与确定性 facts/PV；不会伪造胜率或目差。') : null);
}
