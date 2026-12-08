import type { GamePhase, ReviewUiReportPayload } from '@gosoul/evaluator';
import { glassCard, subCard } from './ui-theme';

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
  { key: 'best', label: '最佳', color: '#2fa36b' },
  { key: 'good', label: '好手', color: '#2aa7c9' },
  { key: 'normal', label: '一般', color: '#94a3b8' },
  { key: 'inaccuracy', label: '欠佳', color: '#d4a017' },
  { key: 'mistake', label: '失误', color: '#a9662a' },
  { key: 'blunder', label: '恶手', color: '#d23b2f' },
];

const TIER_MAP: Record<string, { text: string; color: string }> = {
  best: { text: '最佳', color: '#2fa36b' },
  good: { text: '好手', color: '#2aa7c9' },
  normal: { text: '一般', color: '#94a3b8' },
  inaccuracy: { text: '欠佳', color: '#d4a017' },
  mistake: { text: '失误', color: '#a9662a' },
  blunder: { text: '恶手', color: '#d23b2f' },
  uncertain: { text: '不确定', color: '#cbd5e1' },
};

/**
 * 复盘报告面板（只消费 ReviewUiReportPayload / EvaluationReport，不在 UI 重算任何算法）。
 */
export function ReviewReportPanel(props: ReviewReportPanelProps) {
  const { h, result, currentRevision, loading, progressText, error, phase } = props;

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
        loading ? '正在汇总棋局评估与关键手，请稍候…' : '还没有生成复盘报告。点击「生成复盘报告」即可查看阶段统计、六档发挥分布、关键手与棋力参考。'));
  }

  const { report, payload, analysisRevision } = result;
  const stale = analysisRevision !== currentRevision;
  const phaseData = report.byPhase[phase] ?? report.byPhase.all;
  const visibleBlunders = phaseData.blunders.filter((b) => !b.suppressed).slice(0, 8);

  const maxBucket = Math.max(
    1,
    ...QUALITY_BUCKETS.map((b) => Math.max(phaseData.black.qualityDistribution[b.key] ?? 0, phaseData.white.qualityDistribution[b.key] ?? 0)),
  );

  const caveats: string[] = [];
  if (report.provenance.totalMoves === 0) caveats.push('当前棋谱暂无着法。');
  if (report.provenance.movesNeedingAllowMoves.length > 0) {
    caveats.push(`第 ${report.provenance.movesNeedingAllowMoves.join('、')} 手缺少定向补算，结果标注为不确定。`);
  }
  if (!report.provenance.sameRootEnforced) caveats.push('部分手数未通过同根校验，损失指标仅供参考。');
  caveats.push('棋力估计目前仅作参考，未通过正式对局库校准前统一显示「实验/未校准」。');

  const renderSideRow = (label: string, m: typeof phaseData.black) => h('div', {
    style: { display: 'grid', gridTemplateColumns: '44px repeat(4, 1fr)', gap: 6, fontSize: 12, alignItems: 'center', padding: '6px 0', borderTop: '1px solid rgba(148,163,184,0.14)' },
  },
  h('strong', null, label),
  h('span', null, `损目 ${m.avgScoreLoss.toFixed(2)}`),
  h('span', null, `一选 ${(m.agreement.top1Rate * 100).toFixed(1)}%`),
  h('span', null, `好手 ${(m.agreement.goodRate * 100).toFixed(1)}%`),
  h('span', { style: { color: m.qualityDistribution.blunder > 0 ? '#f87171' : 'inherit' } }, `恶手 ${m.qualityDistribution.blunder}`));

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 10 } },
    header,
    error ? h('div', { style: { fontSize: 12, color: '#ffb4a8' } }, error) : null,
    stale
      ? h('div', { style: { padding: '8px 10px', borderRadius: 8, background: 'rgba(212,160,23,0.16)', border: '1px solid rgba(212,160,23,0.45)', color: '#fde68a', fontSize: 12 } },
        '棋局或规则已更改，当前报告基于旧版本，建议重新生成。')
      : null,

    // 总览 + 阶段切片
    h('div', { style: glassCard },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 8 } },
        h('span', { style: { fontSize: 13, fontWeight: 600 } }, `总览 · ${report.rules} · 贴目 ${report.komi} · ${report.provenance.totalMoves} 手`),
        h('div', { style: { display: 'flex', gap: 4 } },
          ...PHASE_TABS.map((t) => h('button', {
            key: t.id,
            type: 'button',
            onClick: () => props.onPhaseChange(t.id),
            style: {
              padding: '4px 8px', fontSize: 12, borderRadius: 6, cursor: 'pointer',
              border: '1px solid rgba(148,163,184,0.28)',
              background: phase === t.id ? 'rgba(232,196,121,0.2)' : 'transparent',
              color: phase === t.id ? '#e8c479' : 'inherit',
            },
          }, t.label)))),
      renderSideRow('黑方', phaseData.black),
      renderSideRow('白方', phaseData.white)),

    // 六档发挥水准分布（只读 qualityDistribution）
    h('div', { style: glassCard },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 } },
        h('span', { style: { fontSize: 13, fontWeight: 600 } }, '发挥水准六档分布'),
        h('span', { style: { fontSize: 11, opacity: 0.7 } }, '黑（实） / 白（浅）')),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 6, alignItems: 'end', height: 84, paddingTop: 6 } },
        ...QUALITY_BUCKETS.map((b) => {
          const bc = phaseData.black.qualityDistribution[b.key] ?? 0;
          const wc = phaseData.white.qualityDistribution[b.key] ?? 0;
          const bh = Math.max(4, Math.round((bc / maxBucket) * 44));
          const wh = Math.max(4, Math.round((wc / maxBucket) * 44));
          return h('div', { key: b.key, style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 } },
            h('div', { style: { display: 'flex', alignItems: 'flex-end', gap: 3, height: 48 } },
              h('div', { title: `黑 ${b.label}: ${bc}`, style: { width: 10, height: bh, borderRadius: '3px 3px 0 0', background: '#18181b', border: '1px solid rgba(255,255,255,0.3)' } }),
              h('div', { title: `白 ${b.label}: ${wc}`, style: { width: 10, height: wh, borderRadius: '3px 3px 0 0', background: '#f8fafc', opacity: 0.85 } })),
            h('span', { style: { fontSize: 10, padding: '1px 5px', borderRadius: 4, background: b.color, color: '#fff', fontWeight: 600 } }, b.label),
            h('span', { style: { fontSize: 10, opacity: 0.72 } }, `${bc}/${wc}`));
        }))),

    // 棋力卡片（强制保留 实验/未校准 badge）
    h('div', { style: glassCard },
      h('div', { style: { fontSize: 13, fontWeight: 600, marginBottom: 6 } }, '棋力参考'),
      h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 } },
        ...(['black', 'white'] as const).map((side) => {
          const s = payload.strengthDisplay[side];
          return h('div', { key: side, style: subCard },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4, marginBottom: 4 } },
              h('span', { style: { fontSize: 12, opacity: 0.78 } }, side === 'black' ? '黑方' : '白方'),
              h('span', { style: { fontSize: 10, padding: '2px 6px', borderRadius: 99, background: 'rgba(245,158,11,0.18)', color: '#fbbf24' } }, s.badge)),
            h('div', { style: { fontSize: 14, fontWeight: 600 } }, s.rankRange),
            h('div', { style: { fontSize: 11, opacity: 0.65, marginTop: 4, lineHeight: 1.35 } }, s.basisNote));
        }))),

    // 关键手跳转列表
    h('div', { style: glassCard },
      h('div', { style: { fontSize: 13, fontWeight: 600, marginBottom: 6 } }, `关键问题手（${visibleBlunders.length}）`),
      visibleBlunders.length === 0
        ? h('div', { style: { fontSize: 12, opacity: 0.65 } }, '当前阶段暂无显著失误或恶手。')
        : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
            ...visibleBlunders.map((b) => {
              const meta = TIER_MAP[b.tier] ?? TIER_MAP.uncertain!;
              return h('button', {
                key: `${b.nodeId}-${b.turn}`,
                type: 'button',
                onClick: () => props.onJumpToTurn(b.turn),
                style: {
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%',
                  minHeight: 38, padding: '6px 10px', borderRadius: 8, cursor: 'pointer', textAlign: 'left',
                  background: 'rgba(2, 6, 23, 0.35)', border: `1px solid ${meta.color}`, color: 'inherit', fontSize: 12,
                },
              },
              h('span', null, `第 ${b.turn} 手 · ${b.color === 'B' ? '黑' : '白'} · `, h('b', { style: { color: meta.color } }, meta.text)),
              h('span', { style: { opacity: 0.82 } }, `损 ${b.scoreLoss.toFixed(1)} 目 · 胜率 -${(b.winrateLoss * 100).toFixed(1)}%`));
            }))),

    // 限制与不确定性说明
    h('div', { style: { ...glassCard, fontSize: 11, opacity: 0.78, lineHeight: 1.5 } },
      h('strong', { style: { display: 'block', marginBottom: 4, fontSize: 12 } }, '可信度与限制说明'),
      ...caveats.map((c, i) => h('div', { key: i }, `• ${c}`))));
}
