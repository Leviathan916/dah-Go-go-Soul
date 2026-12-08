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
  currentTurn?: number;
  loading: boolean;
  progressText: string;
  error: string;
  phase: GamePhase;
  onPhaseChange: (p: GamePhase) => void;
  onGenerate: () => void;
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
 * 复盘报告面板（13504 风格：KPI 四栏 + 胜率走势 + 问题手 + 六档横向进度条）。
 * 只消费 ReviewUiReportPayload / EvaluationReport，不在 UI 重算任何算法。
 */
export function ReviewReportPanel(props: ReviewReportPanelProps) {
  const { h, result, currentRevision, currentTurn, loading, progressText, error, phase } = props;

  const header = h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
    h('button', {
      type: 'button',
      onClick: props.onGenerate,
      disabled: loading,
      style: props.primaryButtonStyle,
    }, loading ? '生成中…' : (result ? '重新生成报告' : '生成复盘报告')),
    loading
      ? h('button', { type: 'button', onClick: props.onCancel, style: props.buttonStyle }, '取消报告')
      : null,
    progressText ? h('span', { style: { fontSize: 12, opacity: 0.78 } }, progressText) : null);

  if (!result) {
    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 10 } },
      header,
      error ? h('div', { style: { fontSize: 12, color: '#ffb4a8' } }, error) : null,
      h('div', { style: { ...glassCard, fontSize: 13, opacity: 0.82, lineHeight: 1.55 } },
        loading ? '正在汇总棋局评估与关键手，请稍候…' : '还没有生成复盘报告。点击「生成复盘报告」即可查看棋局测评、胜率走势、问题手与六档分布。'));
  }

  const { report, payload, analysisRevision } = result;
  const stale = analysisRevision !== currentRevision;
  const phaseData = report.byPhase[phase] ?? report.byPhase.all;
  const visibleBlunders = phaseData.blunders.filter((b) => !b.suppressed).slice(0, 6);
  const blackTotalValid = Math.max(1, phaseData.black.validMoves);

  const caveats: string[] = [];
  if (report.provenance.totalMoves === 0) caveats.push('当前棋谱暂无着法。');
  if (report.provenance.movesNeedingAllowMoves.length > 0) {
    caveats.push(`第 ${report.provenance.movesNeedingAllowMoves.join('、')} 手缺少定向补算，结果标注为不确定。`);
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

    // 阶段切片 + 棋局测评 KPI 四格（严格只读 report）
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

      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 } },
        h('div', { style: subCard },
          h('div', { style: { fontSize: 14, fontWeight: 700, color: THEME_TOKENS.accentBright } }, payload.strengthDisplay.black.rankRange),
          h('div', { style: { fontSize: 10, color: '#fbbf24', marginTop: 2 } }, payload.strengthDisplay.black.badge)),
        h('div', { style: subCard },
          h('div', { style: { fontSize: 14, fontWeight: 700, color: THEME_TOKENS.accentBright } }, `${(phaseData.black.agreement.top1Rate * 100).toFixed(1)}%`),
          h('div', { style: { fontSize: 10, opacity: 0.7, marginTop: 2 } }, '黑一选吻合')),
        h('div', { style: subCard },
          h('div', { style: { fontSize: 14, fontWeight: 700, color: '#38bdf8' } }, `${(phaseData.black.avgDifficulty.complexityC * 100).toFixed(1)}%`),
          h('div', { style: { fontSize: 10, opacity: 0.7, marginTop: 2 } }, '复杂度(未校准)')),
        h('div', { style: subCard },
          h('div', { style: { fontSize: 14, fontWeight: 700, color: THEME_TOKENS.accentBright } }, `${(phaseData.black.agreement.goodRate * 100).toFixed(1)}%`),
          h('div', { style: { fontSize: 10, opacity: 0.7, marginTop: 2 } }, '黑好手率'))),

      h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 11, opacity: 0.78, marginTop: 8 } },
        h('span', null, `黑损目 ${phaseData.black.avgScoreLoss.toFixed(2)} · 恶手 ${phaseData.black.qualityDistribution.blunder}`),
        h('span', null, `白损目 ${phaseData.white.avgScoreLoss.toFixed(2)} · 一选 ${(phaseData.white.agreement.top1Rate * 100).toFixed(1)}% · ${payload.strengthDisplay.white.rankRange}`))),

    // 胜率走势图
    h('div', { style: glassCard },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 } },
        h('strong', { style: { fontSize: 13 } }, '胜率走势'),
        h('span', { style: { fontSize: 11, opacity: 0.75 } },
          h('span', { style: { color: '#ef4444', marginRight: 8 } }, '● 黑胜率'),
          h('span', { style: { color: '#38bdf8' } }, '● 白胜率'))),
      renderWinrateSvg(h, report.timeline, currentTurn)),

    // 问题手 + 着手质量横向条形分布
    h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 } },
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
        h('strong', { style: { fontSize: 13, display: 'block', marginBottom: 6 } }, '着手质量分布（黑方）'),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
          ...QUALITY_BUCKETS.map((b) => {
            const count = phaseData.black.qualityDistribution[b.key] ?? 0;
            const pct = (count / blackTotalValid) * 100;
            return h('div', { key: b.key, style: { display: 'grid', gridTemplateColumns: '32px 1fr 40px', gap: 6, alignItems: 'center', fontSize: 11 } },
              h('span', { style: { opacity: 0.85 } }, b.label),
              h('div', { style: { height: 7, borderRadius: 4, background: 'rgba(148,163,184,0.16)', overflow: 'hidden' } },
                h('div', { style: { width: `${Math.min(100, Math.round(pct))}%`, height: '100%', background: b.color, borderRadius: 4 } })),
              h('span', { style: { textAlign: 'right', opacity: 0.8 } }, `${pct.toFixed(0)}%`));
          })))),

    // 限制说明
    h('div', { style: { ...glassCard, fontSize: 11, opacity: 0.78, lineHeight: 1.5 } },
      ...caveats.map((c, i) => h('div', { key: i }, `• ${c}`))));
}
