import type { LineEntry } from '@dsh-go/go-core';

export interface ChartPoint { index: number; winrate: number | null; scoreLead: number | null }
export interface ChartMark { index: number; severity: 'mistake' | 'blunder'; color: 'B' | 'W'; loss: number }
export interface ChartModel { points: ChartPoint[]; marks: ChartMark[]; current: number; scoreScale: number }

const LAYOUT = { w: 640, h: 190, l: 38, r: 38, t: 14, b: 22 };

/** line[i] = 第 i 个节点（0=开局）。marks：行棋方目差损失 ≥3 为失误、≥6 为恶手 */
export function chartModel(line: LineEntry[], currentId: string): ChartModel {
  const points: ChartPoint[] = line.map((e, index) => ({
    index, winrate: e.evaluation?.winrate ?? null, scoreLead: e.evaluation?.scoreLead ?? null,
  }));
  const marks: ChartMark[] = [];
  for (let i = 1; i < line.length; i++) {
    const a = points[i - 1]!.scoreLead, b = points[i]!.scoreLead, mv = line[i]!.move;
    if (a === null || b === null || !mv) continue;
    const loss = mv.color === 'B' ? a - b : b - a;
    if (loss >= 3) marks.push({ index: i, severity: loss >= 6 ? 'blunder' : 'mistake', color: mv.color, loss });
  }
  const maxAbs = Math.max(0, ...points.map((p) => Math.abs(p.scoreLead ?? 0)));
  const scoreScale = [10, 20, 30, 50, 80, 120].find((s) => maxAbs <= s) ?? Math.ceil(maxAbs / 10) * 10;
  return { points, marks, current: Math.max(0, line.findIndex((e) => e.id === currentId)), scoreScale };
}

export const chartSize = (): { w: number; h: number } => ({ w: LAYOUT.w, h: LAYOUT.h });

const xAt = (i: number, n: number) => LAYOUT.l + (n <= 1 ? 0 : (i / (n - 1)) * (LAYOUT.w - LAYOUT.l - LAYOUT.r));
const plotH = LAYOUT.h - LAYOUT.t - LAYOUT.b;
const yWin = (wr: number) => LAYOUT.t + (1 - wr) * plotH;
const yScore = (s: number, S: number) => LAYOUT.t + (0.5 - s / (2 * S)) * plotH;

/** 把图内 x 坐标（viewBox 单位）换算成节点下标 */
export function xToIndex(xView: number, n: number): number {
  if (n <= 1) return 0;
  const t = (xView - LAYOUT.l) / (LAYOUT.w - LAYOUT.l - LAYOUT.r);
  return Math.max(0, Math.min(n - 1, Math.round(t * (n - 1))));
}

function pathOf(points: ChartPoint[], pick: (p: ChartPoint) => number | null, y: (v: number) => number): string {
  let d = '', pen = false;
  for (const p of points) {
    const v = pick(p);
    if (v === null) { pen = false; continue; }
    d += `${pen ? 'L' : 'M'}${xAt(p.index, points.length).toFixed(1)} ${y(v).toFixed(1)}`;
    pen = true;
  }
  return d;
}

export function renderChartSvg(m: ChartModel): string {
  const n = m.points.length;
  const S = m.scoreScale;
  const yc = yWin(0.5);
  const win = pathOf(m.points, (p) => p.winrate, yWin);
  const score = pathOf(m.points, (p) => p.scoreLead, (v) => yScore(Math.max(-S, Math.min(S, v)), S));
  // 胜率曲线与 50% 线之间的面积（按连续区间分段）
  let area = '';
  let run: ChartPoint[] = [];
  const flush = () => {
    if (run.length > 1) {
      area += `M${xAt(run[0]!.index, n).toFixed(1)} ${yc}` + run.map((p) => `L${xAt(p.index, n).toFixed(1)} ${yWin(p.winrate!).toFixed(1)}`).join('') +
        `L${xAt(run[run.length - 1]!.index, n).toFixed(1)} ${yc}Z`;
    }
    run = [];
  };
  for (const p of m.points) { if (p.winrate === null) flush(); else run.push(p); }
  flush();

  const marks = m.marks.map((k) => {
    const p = m.points[k.index]!;
    return `<circle class="gc-mark ${k.severity}" cx="${xAt(k.index, n).toFixed(1)}" cy="${yWin(p.winrate ?? 0.5).toFixed(1)}" r="${k.severity === 'blunder' ? 4.5 : 3.5}">` +
      `<title>第${k.index}手 ${k.color === 'B' ? '黑' : '白'} 损失${k.loss.toFixed(1)}目</title></circle>`;
  }).join('');
  const cx = xAt(m.current, n).toFixed(1);
  const L = LAYOUT;
  return `<svg class="gc" viewBox="0 0 ${L.w} ${L.h}" role="img" aria-label="胜率与目差曲线，点击跳转到对应手数" xmlns="http://www.w3.org/2000/svg">` +
    `<line class="gc-mid" x1="${L.l}" x2="${L.w - L.r}" y1="${yc}" y2="${yc}"/>` +
    `<line class="gc-grid" x1="${L.l}" x2="${L.w - L.r}" y1="${L.t}" y2="${L.t}"/><line class="gc-grid" x1="${L.l}" x2="${L.w - L.r}" y1="${L.h - L.b}" y2="${L.h - L.b}"/>` +
    `<path class="gc-area" d="${area}"/><path class="gc-score" d="${score}"/><path class="gc-win" d="${win}"/>${marks}` +
    `<line class="gc-cursor" x1="${cx}" x2="${cx}" y1="${L.t}" y2="${L.h - L.b}"/>` +
    `<g class="gc-axis"><text x="${L.l - 6}" y="${L.t + 4}" text-anchor="end">100%</text><text x="${L.l - 6}" y="${yc + 4}" text-anchor="end">50%</text><text x="${L.l - 6}" y="${L.h - L.b}" text-anchor="end">0%</text>` +
    `<text x="${L.w - L.r + 6}" y="${L.t + 4}">+${S}</text><text x="${L.w - L.r + 6}" y="${yc + 4}">0</text><text x="${L.w - L.r + 6}" y="${L.h - L.b}">−${S}</text>` +
    `<text x="${L.l}" y="${L.h - 6}">0</text><text x="${L.w - L.r}" y="${L.h - 6}" text-anchor="end">${Math.max(0, n - 1)}</text></g>` +
    `<rect class="gc-hit" x="${L.l}" y="${L.t}" width="${L.w - L.l - L.r}" height="${plotH}"/></svg>`;
}
