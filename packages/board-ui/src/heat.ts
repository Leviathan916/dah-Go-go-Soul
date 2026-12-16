import { pointToGtp, type BoardSize, type Candidate, type Color } from '@gosoul/core';

export type Perspective = 'black' | 'mover';

export const RANK_COLORS = ['#2aa7c9', '#2fa36b', '#8bd17c', '#7f8ea3', '#7f8ea3', '#7f8ea3'] as const;
const RANK_LABELS = ['一选', '二选', '三选', '四选', '五选', '六选'] as const;
const STOPS: [number, [number, number, number]][] = [
  [0, [31, 165, 138]],    // 最佳：翡翠绿
  [1, [128, 176, 64]],
  [2.5, [212, 176, 36]],  // 小亏：金
  [5, [224, 122, 43]],
  [10, [210, 59, 47]],    // 大亏：朱红
];

/** 目差损失（目，行棋方视角）→ 颜色 */
export function lossToColor(loss: number): string {
  const l = Math.max(0, loss);
  for (let i = 1; i < STOPS.length; i++) {
    const [x1, c1] = STOPS[i]!;
    if (l <= x1) {
      const [x0, c0] = STOPS[i - 1]!;
      const t = (l - x0) / (x1 - x0);
      return `rgb(${c0.map((v, k) => Math.round(v + (c1[k]! - v) * t)).join(',')})`;
    }
  }
  const last = STOPS[STOPS.length - 1]![1];
  return `rgb(${last.join(',')})`;
}

export interface CandidateView {
  index: number;
  gtp: string;
  x: number;
  y: number;
  /** 半径系数 0..1（按访问数开方缩放） */
  scale: number;
  fill: string;
  rankLabel: string;
  winrateText: string;
  scoreText: string;
  isBest: boolean;
  showLabel: boolean;
  loss: number;
}

/** 候选点 → 热力圆参数（仅保留非 pass 的点；pass 另行展示） */
export function candidateViews(cands: Candidate[], toPlay: Color, size: BoardSize, perspective: Perspective = 'black'): CandidateView[] {
  if (!cands.length) return [];
  const s = toPlay === 'B' ? 1 : -1;
  const maxVisits = Math.max(1, ...cands.map((c) => c.visits));
  const best = cands[0]!;
  const out: CandidateView[] = [];
  cands.forEach((c, index) => {
    if (!c.move) return;
    const loss = Math.max(0, s * best.scoreLead - s * c.scoreLead);
    const wr = perspective === 'black' ? c.winrate : toPlay === 'B' ? c.winrate : 1 - c.winrate;
    const lead = perspective === 'black' ? c.scoreLead : s * c.scoreLead;
    out.push({
      index, gtp: pointToGtp(c.move, size), x: c.move.x, y: c.move.y,
      scale: Math.sqrt(c.visits / maxVisits), fill: RANK_COLORS[Math.min(index, RANK_COLORS.length - 1)]!,
      rankLabel: RANK_LABELS[Math.min(index, RANK_LABELS.length - 1)]!,
      winrateText: (wr * 100).toFixed(wr >= 0.995 || wr <= 0.005 ? 0 : 1).replace(/\.0$/, ''),
      scoreText: `${lead >= 0 ? '+' : '−'}${Math.abs(lead).toFixed(1)}`,
      isBest: index === 0, showLabel: index < 6 && c.visits >= maxVisits * 0.03, loss,
    });
  });
  return out;
}
