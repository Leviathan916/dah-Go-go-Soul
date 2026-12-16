import type { Point } from '@gosoul/core';
import { chartSize, renderChartSvg, xToIndex, type ChartModel } from './render-chart';
import { renderBoardSvg, renderBoardDynamicLayers, renderPvOverlay, type BoardViewState } from './render-board';

export interface BoardCallbacks { onPlay?(p: Point): void; onHoverCandidate?(index: number | null): void }

/** 棋盘视图：整盘用 innerHTML 渲染；悬停变化图只更新叠加层，避免重绘打断指针 */
export class BoardView {
  private state: BoardViewState | null = null;
  private hover: number | null = null;
  private readonly onClick = (e: Event) => {
    const t = (e.target as Element | null)?.closest?.('[data-x]') as SVGElement | null;
    if (t && this.state?.interactive) this.cb.onPlay?.({ x: Number(t.dataset.x), y: Number(t.dataset.y) });
  };
  private readonly onOver = (e: Event) => {
    const c = (e.target as Element | null)?.closest?.('[data-cand]') as SVGElement | null;
    const idx = c ? Number(c.dataset.cand) : null;
    if (idx !== this.hover) { this.hover = idx; this.applyPv(); this.cb.onHoverCandidate?.(idx); }
  };
  private readonly onLeave = () => { if (this.hover !== null) { this.hover = null; this.applyPv(); this.cb.onHoverCandidate?.(null); } };

  constructor(private readonly el: HTMLElement, private readonly cb: BoardCallbacks = {}) {
    el.addEventListener('click', this.onClick);
    el.addEventListener('mouseover', this.onOver);
    el.addEventListener('mouseleave', this.onLeave);
  }

  private staticSig = '';

  update(state: BoardViewState): void {
    this.state = state;
    if (this.hover !== null && !state.candidates[this.hover]) this.hover = null;
    const staticSig = `${state.size.w}x${state.size.h}|${state.showCoords}|${state.uid}`;
    if (staticSig !== this.staticSig || !this.el.querySelector('svg.gb')) {
      this.el.innerHTML = renderBoardSvg(state);
      this.staticSig = staticSig;
    } else {
      // 静态层（网格/坐标/星位/木纹）保持节点身份，只重写动态层
      const layers = renderBoardDynamicLayers(state);
      for (const [cls, html] of Object.entries(layers)) {
        const g = this.el.querySelector(`.${cls}`);
        if (g) g.innerHTML = html;
      }
      const cand = this.el.querySelector('.gb-layer-cand');
      if (cand) {
        if (state.dimCandidates) cand.setAttribute('opacity', '0.45');
        else cand.removeAttribute('opacity');
      }
    }
    this.applyPv();
  }

  private applyPv(): void {
    const slot = this.el.querySelector('[data-slot="pv"]');
    if (slot && this.state) slot.innerHTML = renderPvOverlay(this.state, this.hover);
  }

  destroy(): void {
    this.el.removeEventListener('click', this.onClick);
    this.el.removeEventListener('mouseover', this.onOver);
    this.el.removeEventListener('mouseleave', this.onLeave);
    this.el.innerHTML = '';
  }
}

/** 双曲线图视图：点击或按住拖动即可跳到对应手数 */
export class ChartView {
  private n = 0;
  private dragging = false;
  private lastIndex = -1;
  private readonly seekAt = (e: PointerEvent) => {
    const svg = this.el.querySelector('svg');
    if (!svg || this.n === 0) return;
    const rect = svg.getBoundingClientRect();
    const xView = ((e.clientX - rect.left) / Math.max(1, rect.width)) * chartSize().w;
    const i = xToIndex(xView, this.n);
    if (i !== this.lastIndex) { this.lastIndex = i; this.onSeek(i); }
  };
  private readonly down = (e: PointerEvent) => {
    if (!(e.target as Element).closest?.('.gc-hit')) return;
    this.dragging = true; this.lastIndex = -1;
    try { this.el.setPointerCapture(e.pointerId); } catch { /* 部分环境不支持 */ }
    this.seekAt(e);
  };
  private readonly move = (e: PointerEvent) => { if (this.dragging) this.seekAt(e); };
  private readonly up = () => { this.dragging = false; };

  constructor(private readonly el: HTMLElement, private readonly onSeek: (index: number) => void) {
    el.addEventListener('pointerdown', this.down);
    el.addEventListener('pointermove', this.move);
    el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.up);
  }

  update(model: ChartModel): void {
    this.n = model.points.length;
    this.el.innerHTML = renderChartSvg(model);
  }

  destroy(): void {
    this.el.removeEventListener('pointerdown', this.down);
    this.el.removeEventListener('pointermove', this.move);
    this.el.removeEventListener('pointerup', this.up);
    this.el.removeEventListener('pointercancel', this.up);
    this.el.innerHTML = '';
  }
}

/* ───────── 纯 HTML 片段（复盘关键手 / 候选 / 分支列表） ───────── */

import { escapeXml } from './geometry';

export interface ReviewKeyMoveChip {
  moveNumber: number;
  color: 'B' | 'W';
  severity: string;
  lossScore: number;
  shallowLoss?: number;
  shallowSeverity?: string;
  recommended?: string;
  reasons?: string[];
}

export function keyMoveListHtml(chips: ReviewKeyMoveChip[], selected: number | null = null): string {
  if (!chips.length) return '';
  const list = chips.map((chip, index) => {
    const label = `第${chip.moveNumber}手 ${chip.color === 'B' ? '黑' : '白'} −${chip.lossScore.toFixed(1)}目`;
    const rec = chip.recommended ? ` · 推荐${escapeXml(chip.recommended)}` : '';
    return `<button class="gw-btn ${escapeXml(chip.severity)}" data-act="key" data-index="${index}" aria-pressed="${index === selected}">${label}${rec}</button>`;
  }).join('');
  return `<p class="gw-h" style="margin-top:10px">关键手（点击定位）</p><div class="gw-keys">${list}</div>`;
}

export interface CandidateChip {
  gtp: string;
  winratePct: string;
  scoreLeadText: string;
  visits: number;
}

export function candidateListHtml(chips: CandidateChip[], selected: number | null = null): string {
  if (!chips.length) return '';
  const list = chips.map((chip, index) =>
    `<button class="gw-btn" data-act="cand" data-index="${index}" aria-pressed="${index === selected}">${escapeXml(chip.gtp)} ${escapeXml(chip.winratePct)}% ${escapeXml(chip.scoreLeadText)}</button>`).join('');
  const nav = chips.length > 1
    ? `<div class="gw-btns" style="margin-top:6px"><button class="gw-btn" data-act="cand-prev" aria-label="上一个候选">‹ 上一个</button><button class="gw-btn" data-act="cand-next" aria-label="下一个候选">下一个 ›</button></div>`
    : '';
  return `<p class="gw-h" style="margin-top:10px">AI 候选（点击切换预览）</p><div class="gw-vars">${list}</div>${nav}`;
}

export interface VariationChip {
  id: string;
  label: string;
  name?: string;
}

export function variationListHtml(chips: VariationChip[], allowEdit: boolean): string {
  if (chips.length === 0) return '';
  const rows = chips.map((chip) => {
    const name = chip.name ? ` <span class="muted">${escapeXml(chip.name)}</span>` : '';
    const edit = allowEdit
      ? `<button class="gw-btn" data-act="rename-var" data-node="${escapeXml(chip.id)}" aria-label="重命名分支">改名</button>` +
        `<button class="gw-btn" data-act="delete-var" data-node="${escapeXml(chip.id)}" aria-label="删除分支">删除</button>`
      : '';
    return `<div class="gw-var-row"><button class="gw-btn" data-act="var" data-node="${escapeXml(chip.id)}">${escapeXml(chip.label)}</button>${name}${edit}</div>`;
  }).join('');
  return `<p class="gw-h" style="margin-top:10px">变化分支</p><div class="gw-vars">${rows}</div>`;
}
