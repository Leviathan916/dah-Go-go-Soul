import type { GameSnapshot } from '@gosoul/core';
import { rulesLabel, type EngineStatusView } from '@gosoul/board-ui';
import type { ReviewUiReportPayload } from '@gosoul/evaluator';
import { ENGINE_LABEL, ENGINE_TONE, glassCard, miniButton, primaryButton, subCard } from './ui-theme';

export interface HomePageProps {
  h: typeof import('react').createElement;
  snap: GameSnapshot | null;
  displayPlayers?: { black: string; white: string };
  engine?: EngineStatusView;
  deployStatus?: { status: string; message: string; version?: string } | null;
  recentReport: { payload: ReviewUiReportPayload; gameId: string } | null;
  libraryCount: number;
  onGoReview: () => void;
  onGoLibrary: () => void;
  onGoMine: () => void;
  onNewGame: () => void;
  onGoTsumego: () => void;
}

export function HomePage(props: HomePageProps) {
  const { h, snap, displayPlayers, engine, deployStatus, recentReport, libraryCount } = props;
  const engineState = engine?.state ?? 'stopped';
  const blackName = displayPlayers?.black || snap?.info.playerBlack || '黑方';
  const whiteName = displayPlayers?.white || snap?.info.playerWhite || '白方';

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
    // 1. 继续上次 / 当前棋局卡片
    h('div', { style: glassCard },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 } },
        h('strong', { style: { fontSize: 15 } }, '当前棋局'),
        h('span', { style: { fontSize: 11, opacity: 0.7 } }, snap ? `${snap.size.w}×${snap.size.h} · ${rulesLabel(snap.info.rules)} · 贴目 ${snap.info.komi}` : '未连接')),
      snap
        ? h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
            h('div', { style: { fontSize: 13, lineHeight: 1.5 } },
              h('div', { style: { fontWeight: 600 } }, `${blackName} vs ${whiteName}`),
              h('div', { style: { fontSize: 12, opacity: 0.72 } }, `当前第 ${snap.moveNumber} 手 · 主线共 ${Math.max(0, snap.line.length - 1)} 手`)),
            h('button', { type: 'button', style: primaryButton, onClick: props.onGoReview }, '继续复盘 / 研究'))
        : h('div', { style: { fontSize: 13, opacity: 0.7 } }, '正在同步当前棋局…')),

    // 2. 快速开始（精简：导入 SGF 统一归口到「棋谱库」）
    h('div', { style: glassCard },
      h('strong', { style: { fontSize: 14, display: 'block', marginBottom: 8 } }, '快速开始'),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 } },
        h('button', { type: 'button', style: miniButton, onClick: props.onNewGame }, '新建棋局'),
        h('button', { type: 'button', style: miniButton, onClick: props.onGoLibrary }, `棋谱库 (${libraryCount})`))),

    // 3. 引擎与部署状态卡
    h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 } },
      h('div', { style: glassCard },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 } },
          h('strong', { style: { fontSize: 14 } }, 'KataGo 引擎'),
          h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 } },
            h('i', { style: { width: 8, height: 8, borderRadius: 4, background: ENGINE_TONE[engineState] } }),
            ENGINE_LABEL[engineState])),
        h('div', { style: { fontSize: 12, opacity: 0.72, marginBottom: 8 } },
          `${engine?.model ? `模型：${engine.model}` : '未检测到模型标签'}${deployStatus ? ` · 部署：${deployStatus.status}` : ''}`),
        h('button', { type: 'button', style: { ...miniButton, minHeight: 36, fontSize: 12 }, onClick: props.onGoMine }, '管理引擎与一键部署')),

      // 4. 最近报告卡
      h('div', { style: glassCard },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 } },
          h('strong', { style: { fontSize: 14 } }, '最近复盘报告'),
          recentReport
            ? h('span', { style: { fontSize: 10, padding: '2px 6px', borderRadius: 99, background: 'rgba(245,158,11,0.18)', color: '#fbbf24' } }, recentReport.payload.strengthDisplay.black.badge)
            : null),
        recentReport
          ? h('div', { style: { fontSize: 12, opacity: 0.82, marginBottom: 8 } },
              `黑方 ${recentReport.payload.strengthDisplay.black.rankRange} · 白方 ${recentReport.payload.strengthDisplay.white.rankRange}`)
          : h('div', { style: { fontSize: 12, opacity: 0.68, marginBottom: 8 } }, '还没有生成复盘报告，可在复盘页一键生成。'),
        h('button', { type: 'button', style: { ...miniButton, minHeight: 36, fontSize: 12 }, onClick: props.onGoReview }, '查看工作台'))),

    // 5. 成长与训练说明（不做假曲线/假题库）
    h('div', { style: glassCard },
      h('strong', { style: { fontSize: 14, display: 'block', marginBottom: 6 } }, '成长趋势与专项训练'),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 } },
        h('div', { style: subCard },
          h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 3 } }, '成长曲线'),
          h('div', { style: { fontSize: 12, opacity: 0.68 } }, '暂无历史趋势数据；棋魂不会绘制虚构的段位成长曲线。')),
        h('div', { style: subCard },
          h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 3 } }, '死活题训练（MakaGO 自适应引擎）'),
          h('div', { style: { fontSize: 12, opacity: 0.72, marginBottom: 6 } }, '支持 30k–9d 自适应升降级、错题间隔重复与 SGF 题集导入。'),
          h('button', { type: 'button', style: { ...miniButton, minHeight: 32, fontSize: 12 }, onClick: props.onGoTsumego }, '进入死活训练')))));
}
