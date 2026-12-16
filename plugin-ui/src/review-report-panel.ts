import type { GamePhase, ReviewUiReportPayload } from '@gosoul/evaluator';
import { THEME_TOKENS, glassCard, subCard } from './ui-theme';

export interface ReviewReportPanelProps {
  React: typeof import('react');
  h: typeof import('react').createElement;
  result: {
    report: ReviewUiReportPayload['report'];
    payload: ReviewUiReportPayload;
    analysisRevision: number;
    requestId: string;
  } | null;
  currentRevision: number;
  evidenceStale?: boolean;
  currentTurn?: number;
  loading: boolean;
  progressText: string;
  error: string;
  phase: GamePhase;
  onPhaseChange: (p: GamePhase) => void;
  onGenerate: () => void;
  onFullScanAndReport?: () => void;
  onCancel: () => void;
  onJumpToTurn: (turn: number) => void;
  buttonStyle: Record<string, string | number>;
  primaryButtonStyle: Record<string, string | number>;
}

const PHASE_TABS: Array<{ id: GamePhase; label: string }> = [
  { id: 'all', label: '全盘' },
  { id: 'opening', label: '布局' },
  { id: 'middlegame', label: '中盘' },
  { id: 'endgame', label: '官子' },
];

const QUALITY_BUCKETS: Array<{ key: 'best' | 'good' | 'normal' | 'inaccuracy' | 'mistake' | 'blunder'; label: string; color: string }> = [
  { key: 'best', label: '最佳', color: '#10b981' },
  { key: 'good', label: '好手', color: '#2dd4bf' },
  { key: 'normal', label: '一般', color: '#94a3b8' },
  { key: 'inaccuracy', label: '欠佳', color: '#f59e0b' },
  { key: 'mistake', label: '失误', color: '#f97316' },
  { key: 'blunder', label: '恶手', color: '#ef4444' },
];

const TIER_MAP: Record<string, { text: string; color: string }> = {
  best: { text: '最佳', color: '#10b981' },
  good: { text: '好手', color: '#2dd4bf' },
  normal: { text: '一般', color: '#94a3b8' },
  inaccuracy: { text: '欠佳', color: '#f59e0b' },
  mistake: { text: '失误', color: '#f97316' },
  blunder: { text: '恶手', color: '#ef4444' },
  uncertain: { text: '不确定', color: '#cbd5e1' },
};

function renderWinrateSvg(h: typeof import('react').createElement, timeline: ReviewUiReportPayload['report']['timeline'], currentTurn?: number) {
  if (timeline.length === 0) {
    return h('div', { style: { fontSize: 12, opacity: 0.65, padding: '16px 0', textAlign: 'center' } }, '暂无走势数据');
  }
  const W = 320;
  const H = 110;
  const padX = 10;
  const padY = 10;
  const iw = W - padX * 2;
  const ih = H - padY * 2;
  const n = Math.max(1, timeline.length - 1);

  const blackPts = timeline.map((pt, i) => {
    const x = padX + (i / n) * iw;
    const y = padY + (1 - pt.blackWinrate) * ih;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  const whitePts = timeline.map((pt, i) => {
    const x = padX + (i / n) * iw;
    const y = padY + pt.blackWinrate * ih;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  const curIdx = currentTurn !== undefined ? timeline.findIndex((t) => t.turn === currentTurn) : -1;
  const curX = curIdx >= 0 ? padX + (curIdx / n) * iw : null;

  return h('svg', { viewBox: `0 0 ${W} ${H}`, style: { width: '100%', height: 'auto', display: 'block' } },
    h('line', { x1: padX, y1: padY + ih * 0.5, x2: W - padX, y2: padY + ih * 0.5, stroke: 'rgba(148,163,184,0.22)', strokeDasharray: '3 3' }),
    h('polyline', { fill: 'none', stroke: '#ef4444', strokeWidth: 1.8, points: blackPts }),
    h('polyline', { fill: 'none', stroke: '#38bdf8', strokeWidth: 1.5, opacity: 0.85, points: whitePts }),
    curX !== null ? h('line', { x1: curX, y1: padY, x2: curX, y2: H - padY, stroke: '#10b981', strokeWidth: 1.4, strokeDasharray: '2 2' }) : null);
}

/**
 * 复盘报告面板（对称展示黑/白双方测评 KPI + 黑/白双条六档分布 + 胜率走势 + 问题手）。
 * 只消费 ReviewUiReportPayload / EvaluationReport，不在 UI 重算任何算法。
 */
export function ReviewReportPanel(props: ReviewReportPanelProps) {
  const { React, h, result, currentRevision, currentTurn, loading, progressText, error, phase } = props;
  const [evalSide, setEvalSide] = React.useState<'black' | 'white'>('black');

  const header = h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
    h('button', {
      type: 'button',
      onClick: props.onGenerate,
      disabled: loading,
      style: props.primaryButtonStyle,
    }, loading ? '生成中…' : (result ? '重新生成报告' : '生成复盘报告')),
    props.onFullScanAndReport
      ? h('button', {
          type: 'button',
          onClick: props.onFullScanAndReport,
          disabled: loading,
          style: props.buttonStyle,
        }, '全盘扫描并生成')
      : null,
    loading
      ? h('button', { type: 'button', onClick: props.onCancel, style: props.buttonStyle }, '取消')
      : null,
    progressText ? h('span', { style: { fontSize: 12, opacity: 0.78 } }, progressText) : null);

  if (!result) {
    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 10 } },
      header,
      error ? h('div', { style: { fontSize: 12, color: '#ffb4a8' } }, error) : null,
      h('div', { style: { ...glassCard, fontSize: 13, opacity: 0.82, lineHeight: 1.55 } },
        loading
          ? '正在分析与汇总棋局评估，请稍候…'
          : '还没有生成复盘报告。若当前棋谱尚未全盘分析，建议点击「全盘扫描并生成」；若已有足够缓存可直接点「生成复盘报告」。'));
  }

  const { report, payload, analysisRevision } = result;
  const stale = props.evidenceStale || analysisRevision !== currentRevision;
  const phaseData = report.byPhase[phase] ?? report.byPhase.all;
  const activeMetrics = evalSide === 'black' ? phaseData.black : phaseData.white;
  const activeStrength = evalSide === 'black' ? payload.strengthDisplay.black : payload.strengthDisplay.white;
  const visibleBlunders = phaseData.blunders.filter((b) => !b.suppressed).slice(0, 6);

  const blackValid = Math.max(1, phaseData.black.validMoves);
  const whiteValid = Math.max(1, phaseData.white.validMoves);
  const evaluatedTotal = report.byPhase.all.black.validMoves + report.byPhase.all.white.validMoves;
  const totalMoves = report.provenance.totalMoves;

  const caveats: string[] = [];
  if (totalMoves === 0) {
    caveats.push('当前棋谱暂无着法。');
  } else if (evaluatedTotal < totalMoves) {
    caveats.push(`当前仅 ${evaluatedTotal}/${totalMoves} 手具备有效评估（其余手数未进缓存或缺少根局面分析）；可点击「全盘扫描并生成」补齐整盘统计。`);
  }
  if (report.provenance.movesNeedingAllowMoves.length > 0) {
    caveats.push(`第 ${report.provenance.movesNeedingAllowMoves.slice(0, 12).join('、')}${report.provenance.movesNeedingAllowMoves.length > 12 ? '…' : ''} 手缺少定向补算，结果标注为不确定。`);
  }
  if (!report.provenance.sameRootEnforced) caveats.push('部分手数未通过同根校验，损失指标仅供参考。');
  caveats.push('棋力估计未经正式对局库回归前统一显示「实验/未校准」。');

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 10 } },
    header,
    error ? h('div', { style: { fontSize: 12, color: '#ffb4a8' } }, error) : null,
    stale
      ? h('div', { style: { padding: '8px 10px', borderRadius: 8, background: 'rgba(245,158,11,0.16)', border: '1px solid rgba(245,158,11,0.45)', color: '#fde68a', fontSize: 12 } },
        '棋局或规则已更改，当前报告基于旧版本，建议重新生成。')
      : null,
    totalMoves > 0 && evaluatedTotal < Math.max(2, Math.floor(totalMoves * 0.5))
      ? h('div', { style: { padding: '8px 10px', borderRadius: 8, background: 'rgba(56,189,248,0.14)', border: '1px solid rgba(56,189,248,0.38)', color: '#bae6fd', fontSize: 12 } },
        `提示：整盘共 ${totalMoves} 手，当前仅 ${evaluatedTotal} 手有缓存评估，所以部分阶段显示 0%。点击上方「全盘扫描并生成」即可得到完整曲线与各阶段统计。`)
      : null,

    // 阶段切片 + 黑/白双方对称棋局测评 KPI 四格
    h('div', { style: glassCard },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 8 } },
        h('span', { style: { fontSize: 13, fontWeight: 600 } }, `棋局测评 · ${report.rules} · 贴目 ${report.komi}`),
        h('div', { style: { display: 'flex', gap: 4 } },
          ...PHASE_TABS.map((t) => h('button', {
            key: t.id, type: 'button', onClick: () => props.onPhaseChange(t.id),
            style: {
              padding: '3px 8px', fontSize: 11, borderRadius: 6, cursor: 'pointer',
              border: phase === t.id ? `1px solid ${THEME_TOKENS.accent}` : '1px solid rgba(148,163,184,0.24)',
              background: phase === t.id ? THEME_TOKENS.accentBg : 'transparent',
              color: phase === t.id ? THEME_TOKENS.accentBright : 'inherit',
            },
          }, t.label)))),

      // 黑方 / 白方视角切换
      h('div', { style: { display: 'flex', gap: 6, marginBottom: 8 } },
        ...(['black', 'white'] as const).map((s) => h('button', {
          key: s, type: 'button', onClick: () => setEvalSide(s),
          style: {
            padding: '4px 10px', fontSize: 12, borderRadius: 6, cursor: 'pointer',
            border: evalSide === s ? `1px solid ${THEME_TOKENS.accent}` : '1px solid rgba(148,163,184,0.22)',
            background: evalSide === s ? THEME_TOKENS.accentBg : 'rgba(2,6,23,0.35)',
            color: evalSide === s ? THEME_TOKENS.accentBright : 'inherit',
            fontWeight: evalSide === s ? 600 : 400,
          },
        }, s === 'black' ? `黑方（${phaseData.black.validMoves}手）` : `白方（${phaseData.white.validMoves}手）`))),

      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 } },
        h('div', { style: subCard },
          h('div', { style: { fontSize: 13, fontWeight: 700, color: THEME_TOKENS.accentBright } }, activeStrength.rankRange),
          h('div', { style: { fontSize: 10, color: '#fbbf24', marginTop: 2 } }, activeStrength.badge)),
        h('div', { style: subCard },
          h('div', { style: { fontSize: 14, fontWeight: 700, color: THEME_TOKENS.accentBright } }, `${(activeMetrics.agreement.top1Rate * 100).toFixed(1)}%`),
          h('div', { style: { fontSize: 10, opacity: 0.7, marginTop: 2 } }, `${evalSide === 'black' ? '黑' : '白'}一选吻合`)),
        h('div', { style: subCard },
          h('div', { style: { fontSize: 14, fontWeight: 700, color: '#38bdf8' } }, `${(activeMetrics.avgDifficulty.complexityC * 100).toFixed(1)}%`),
          h('div', { style: { fontSize: 10, opacity: 0.7, marginTop: 2 } }, '复杂度(未校准)')),
        h('div', { style: subCard },
          h('div', { style: { fontSize: 14, fontWeight: 700, color: THEME_TOKENS.accentBright } }, `${(activeMetrics.agreement.goodRate * 100).toFixed(1)}%`),
          h('div', { style: { fontSize: 10, opacity: 0.7, marginTop: 2 } }, `${evalSide === 'black' ? '黑' : '白'}好手率`))),

      h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 11, opacity: 0.78, marginTop: 8, flexWrap: 'wrap', gap: 6 } },
        h('span', null, `黑：损目 ${phaseData.black.avgScoreLoss.toFixed(2)} · 恶手 ${phaseData.black.qualityDistribution.blunder} · ${payload.strengthDisplay.black.rankRange}`),
        h('span', null, `白：损目 ${phaseData.white.avgScoreLoss.toFixed(2)} · 恶手 ${phaseData.white.qualityDistribution.blunder} · ${payload.strengthDisplay.white.rankRange}`))),

    // 胜率走势图
    h('div', { style: glassCard },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 } },
        h('strong', { style: { fontSize: 13 } }, '胜率走势'),
        h('span', { style: { fontSize: 11, opacity: 0.75 } },
          h('span', { style: { color: '#ef4444', marginRight: 8 } }, '黑胜率'),
          h('span', { style: { color: '#38bdf8' } }, '白胜率'))),
      renderWinrateSvg(h, report.timeline, currentTurn)),

    // 问题手 + 黑/白双方对称着手质量横向条形分布
    h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 } },
      h('div', { style: glassCard },
        h('strong', { style: { fontSize: 13, display: 'block', marginBottom: 6 } }, `问题手（${visibleBlunders.length}）`),
        visibleBlunders.length === 0
          ? h('div', { style: { fontSize: 12, opacity: 0.65 } }, '当前阶段暂无显著失误。')
          : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
              ...visibleBlunders.map((b) => {
                const meta = TIER_MAP[b.tier] ?? TIER_MAP.uncertain!;
                return h('button', {
                  key: `${b.nodeId}-${b.turn}`, type: 'button', onClick: () => props.onJumpToTurn(b.turn),
                  style: {
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%',
                    minHeight: 34, padding: '4px 8px', borderRadius: 7, cursor: 'pointer', textAlign: 'left',
                    background: 'rgba(2,6,23,0.45)', border: `1px solid ${meta.color}`, color: 'inherit', fontSize: 11,
                  },
                },
                h('span', null, `第 ${b.turn} 手 · ${b.color === 'B' ? '黑' : '白'} · `, h('b', { style: { color: meta.color } }, meta.text)),
                h('span', { style: { opacity: 0.85 } }, `-${b.scoreLoss.toFixed(1)}目 ›`));
              }))),

      h('div', { style: glassCard },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 } },
          h('strong', { style: { fontSize: 13 } }, '着手质量分布（黑白对照）'),
          h('span', { style: { fontSize: 10, opacity: 0.72 } }, '上黑 / 下白')),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
          ...QUALITY_BUCKETS.map((b) => {
            const bCount = phaseData.black.qualityDistribution[b.key] ?? 0;
            const wCount = phaseData.white.qualityDistribution[b.key] ?? 0;
            const bPct = phaseData.black.validMoves > 0 ? (bCount / blackValid) * 100 : 0;
            const wPct = phaseData.white.validMoves > 0 ? (wCount / whiteValid) * 100 : 0;
            return h('div', { key: b.key, style: { display: 'grid', gridTemplateColumns: '32px 1fr 64px', gap: 6, alignItems: 'center', fontSize: 11 } },
              h('span', { style: { color: b.color, fontWeight: 600 } }, b.label),
              h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2 } },
                h('div', { title: `黑 ${b.label}: ${bCount}`, style: { height: 5, borderRadius: 3, background: 'rgba(148,163,184,0.16)', overflow: 'hidden' } },
                  h('div', { style: { width: `${Math.min(100, Math.round(bPct))}%`, height: '100%', background: b.color, borderRadius: 3 } })),
                h('div', { title: `白 ${b.label}: ${wCount}`, style: { height: 5, borderRadius: 3, background: 'rgba(148,163,184,0.12)', overflow: 'hidden' } },
                  h('div', { style: { width: `${Math.min(100, Math.round(wPct))}%`, height: '100%', background: b.color, opacity: 0.55, borderRadius: 3 } }))),
              h('span', { style: { textAlign: 'right', fontSize: 10, opacity: 0.85 } }, `${bPct.toFixed(0)}% / ${wPct.toFixed(0)}%`));
          })))),

    // 限制说明
    h('div', { style: { ...glassCard, fontSize: 11, opacity: 0.78, lineHeight: 1.5 } },
      ...caveats.map((c, i) => h('div', { key: i }, `• ${c}`))));
}
