import type { BoardSize, Candidate, Color, Marker, Move, Point, Stone } from '@gosoul/core';
import { CELL, MARGIN, boardPixels, escapeXml, px, starPoints } from './geometry';
import { candidateViews, type Perspective } from './heat';
import { GTP_COLUMNS_UI } from './coords';

export interface BoardViewState {
  size: BoardSize;
  board: Stone[][];
  moveOrder: number[][];
  lastMove: Move | null;
  koPoint: Point | null;
  nextPlayer: Color;
  markers: Marker[];
  candidates: Candidate[];
  /** 候选点对应的行棋方（evaluation.toPlay） */
  candidatesToPlay: Color;
  /** 设置/版本过期时灰显旧候选（仅限同棋局同节点） */
  dimCandidates?: boolean;
  ownership?: number[];
  showMoveNumbers: 'off' | 'last' | 'all';
  /** showMoveNumbers='last' 时显示最近几手 */
  lastN: number;
  showCoords: boolean;
  perspective: Perspective;
  interactive: boolean;
  /** 实例唯一前缀，避免同页多个棋盘的 <defs> id 冲突 */
  uid: string;
  /** 当前着法的质量颜色（俗手/疑问手/恶手等），画在最后一手外圈 */
  qualityColor?: string;
  /** 常驻变化图（0 = 一选），与 hover 的 PV 共用图层 */
  pvIndex?: number | null;
  /** Commentary 面板的独立 PV 预览（真实黑白棋子，不是 LB 文字） */
  previewPv?: { point: Point; color: Color; n: number }[];
  /** 形势判断：死子标记矩阵（deadStones[y][x] = true 表示该棋子判死） */
  deadStones?: boolean[][];
}

const R = CELL * 0.47;

const isPvActive = (s: BoardViewState): boolean =>
  Boolean(s.previewPv?.length) || (s.pvIndex !== null && s.pvIndex !== undefined);

function stoneShapes(s: BoardViewState): string {
  let out = '';
  const pvActive = isPvActive(s);
  const maxOrder = Math.max(0, ...s.moveOrder.flat());
  for (let y = 0; y < s.size.h; y++) for (let x = 0; x < s.size.w; x++) {
    const st = s.board[y]![x];
    if (!st) continue;
    const isDead = !!s.deadStones?.[y]?.[x];
    out += `<circle class="gb-stone gb-${st === 'B' ? 'b' : 'w'}${isDead ? ' gb-dead' : ''}" cx="${px(x)}" cy="${px(y)}" r="${R}" fill="url(#${s.uid}-${st === 'B' ? 'b' : 'w'})"${isDead ? ' opacity="0.52"' : ''}/>`;
    const n = s.moveOrder[y]![x]!;
    const show = !pvActive && (s.showMoveNumbers === 'all' || (s.showMoveNumbers === 'last' && n > 0 && n > maxOrder - s.lastN));
    if (show && n > 0) out += `<text class="gb-num ${st === 'B' ? 'on-b' : 'on-w'}" x="${px(x)}" y="${px(y)}" style="fill:${st === 'B' ? '#fff' : '#111'};font-size:13px;font-weight:600;text-anchor:middle">${n}</text>`;
  }
  return out;
}

function previewPvShapes(s: BoardViewState): string {
  if (!s.previewPv?.length) return '';
  let out = '';
  s.previewPv.forEach((m, i) => {
    if (s.board[m.point.y]?.[m.point.x]) return;
    out += `<circle class="gb-pvstone gb-${m.color === 'B' ? 'b' : 'w'}" cx="${px(m.point.x)}" cy="${px(m.point.y)}" r="${R}" fill="url(#${s.uid}-${m.color === 'B' ? 'b' : 'w'})" opacity="0.9"/>` +
      `<text class="gb-num ${m.color === 'B' ? 'on-b' : 'on-w'}" x="${px(m.point.x)}" y="${px(m.point.y)}" style="fill:${m.color === 'B' ? '#fff' : '#111'};font-size:13px;font-weight:600;text-anchor:middle">${m.n ?? i + 1}</text>`;
  });
  return out;
}

function markerShapes(s: BoardViewState): string {
  let out = '';
  const pvActive = isPvActive(s);
  const last = s.lastMove?.point;
  if (!pvActive && last && s.board[last.y]?.[last.x] && s.showMoveNumbers !== 'all')
    out += `<circle class="gb-last ${s.lastMove!.color === 'B' ? 'on-b' : 'on-w'}" cx="${px(last.x)}" cy="${px(last.y)}" r="${CELL * 0.22}" style="fill:none;stroke:${s.lastMove!.color === 'B' ? '#fff' : '#111'};stroke-width:2"/>`;
  if (s.koPoint) out += `<rect class="gb-ko" x="${px(s.koPoint.x) - 6}" y="${px(s.koPoint.y) - 6}" width="12" height="12"/>`;
  if (!pvActive && last && s.qualityColor) out += `<circle class="gb-quality" cx="${px(last.x)}" cy="${px(last.y)}" r="${CELL * 0.44}" fill="none" stroke="${s.qualityColor}" stroke-width="3" pointer-events="none"/>`;
  for (const m of s.markers) {
    if (m.point.x >= s.size.w || m.point.y >= s.size.h) continue;
    const cx = px(m.point.x), cy = px(m.point.y);
    const st = s.board[m.point.y]![m.point.x];
    const cls = `gb-mk ${st === 'B' ? 'on-b' : st === 'W' ? 'on-w' : 'on-empty'}`;
    const a = CELL * 0.28;
    switch (m.kind) {
      case 'TR': out += `<path class="${cls}" d="M${cx} ${cy - a} L${cx + a} ${cy + a * 0.8} L${cx - a} ${cy + a * 0.8}Z"/>`; break;
      case 'SQ': out += `<rect class="${cls}" x="${cx - a * 0.8}" y="${cy - a * 0.8}" width="${a * 1.6}" height="${a * 1.6}"/>`; break;
      case 'CR': out += `<circle class="${cls}" cx="${cx}" cy="${cy}" r="${a * 0.9}"/>`; break;
      case 'MA': out += `<path class="${cls}" d="M${cx - a} ${cy - a}L${cx + a} ${cy + a}M${cx + a} ${cy - a}L${cx - a} ${cy + a}"/>`; break;
      case 'LB': out += `<text class="gb-label ${st === 'B' ? 'on-b' : st === 'W' ? 'on-w' : 'on-empty'}" x="${cx}" y="${cy}">${escapeXml((m.label ?? '').slice(0, 3))}</text>`; break;
    }
  }
  return out;
}

function ownershipShapes(s: BoardViewState): string {
  if (!s.ownership) return '';
  let out = '';
  for (let y = 0; y < s.size.h; y++) for (let x = 0; x < s.size.w; x++) {
    if (s.board[y]?.[x]) continue;
    const o = s.ownership[y * s.size.w + x] ?? 0;
    if (Math.abs(o) < 0.22) continue;
    const half = CELL * 0.19 * Math.min(1, Math.abs(o) + 0.25);
    const stroke = o > 0 ? 'rgba(255,255,255,0.28)' : 'rgba(17,17,17,0.35)';
    out += `<rect class="gb-own ${o > 0 ? 'own-b' : 'own-w'}" x="${px(x) - half}" y="${px(y) - half}" width="${half * 2}" height="${half * 2}" style="fill:${o > 0 ? '#111' : '#fff'};stroke:${stroke};stroke-width:0.8;opacity:${(0.45 + 0.45 * Math.abs(o)).toFixed(2)}"/>`;
  }
  return out;
}

function deadStoneShapes(s: BoardViewState): string {
  if (!s.deadStones) return '';
  let out = '';
  const half = CELL * 0.18;
  for (let y = 0; y < s.size.h; y++) for (let x = 0; x < s.size.w; x++) {
    if (!s.deadStones[y]?.[x]) continue;
    const st = s.board[y]?.[x];
    if (!st) continue;
    const fill = st === 'B' ? '#ffffff' : '#111111';
    const stroke = st === 'B' ? '#111111' : '#ffffff';
    out += `<rect class="gb-dead-mark" x="${px(x) - half}" y="${px(y) - half}" width="${half * 2}" height="${half * 2}" fill="${fill}" stroke="${stroke}" stroke-width="1" pointer-events="none"/>`;
  }
  return out;
}

function candidateShapes(s: BoardViewState): string {
  let out = '';
  for (const v of candidateViews(s.candidates, s.candidatesToPlay, s.size, s.perspective)) {
    if (s.board[v.y]![v.x]) continue;
    const r = CELL * (0.3 + 0.18 * v.scale);
    out += `<g class="gb-cand" data-cand="${v.index}" data-x="${v.x}" data-y="${v.y}">` +
      `<circle cx="${px(v.x)}" cy="${px(v.y)}" r="${r.toFixed(1)}" fill="${v.fill}" ${v.isBest ? 'class="best"' : ''}/>` +
      (v.showLabel
        ? `<text class="gb-wr" x="${px(v.x)}" y="${px(v.y) - 3}" style="fill:#fff;font-size:11px;font-weight:700;text-anchor:middle">${v.winrateText}</text><text class="gb-sc" x="${px(v.x)}" y="${px(v.y) + 8}" style="fill:#fff;font-size:9px;font-weight:600;text-anchor:middle">${v.scoreText}</text>`
        : '') +
      `<title>${escapeXml(`${v.rankLabel} ${v.gtp}  胜率${v.winrateText}%  目差${v.scoreText}  损失${v.loss.toFixed(1)}目`)}</title></g>`;
  }
  return out;
}

/** 悬停候选点时叠加的变化图：编号幽灵子，颜色从行棋方开始交替 */
export function renderPvOverlay(s: BoardViewState, candidateIndex: number | null): string {
  if (candidateIndex === null) return '';
  const c = s.candidates[candidateIndex];
  if (!c) return '';
  let color: Color = s.candidatesToPlay;
  let out = '';
  c.pv.forEach((p, i) => {
    if (p && p.x < s.size.w && p.y < s.size.h) {
      out += `<circle class="gb-pvstone gb-${color === 'B' ? 'b' : 'w'}" cx="${px(p.x)}" cy="${px(p.y)}" r="${R}" fill="url(#${s.uid}-${color === 'B' ? 'b' : 'w'})"/>` +
        `<text class="gb-num ${color === 'B' ? 'on-b' : 'on-w'}" x="${px(p.x)}" y="${px(p.y)}">${i + 1}</text>`;
    }
    color = color === 'B' ? 'W' : 'B';
  });
  return out;
}

function hitShapes(s: BoardViewState): string {
  if (!s.interactive) return '';
  const ghost = s.nextPlayer === 'B' ? 'b' : 'w';
  let hits = '';
  for (let y = 0; y < s.size.h; y++) for (let x = 0; x < s.size.w; x++) {
    if (s.board[y]![x]) continue;
    hits += `<g class="gb-pt" data-x="${x}" data-y="${y}"><rect x="${px(x) - CELL / 2}" y="${px(y) - CELL / 2}" width="${CELL}" height="${CELL}"/>` +
      `<circle class="gb-ghost gb-${ghost}" cx="${px(x)}" cy="${px(y)}" r="${R}"/></g>`;
  }
  return hits;
}

/** 各动态层内容：局面更新时只重写这些层，静态层（网格/坐标/星位）保持节点身份。 */
export function renderBoardDynamicLayers(s: BoardViewState): Record<string, string> {
  return {
    'gb-layer-own': ownershipShapes(s),
    'gb-layer-hit': hitShapes(s),
    'gb-layer-stones': stoneShapes(s),
    'gb-layer-cand': !isPvActive(s) ? candidateShapes(s) : '',
    'gb-layer-marks': markerShapes(s) + deadStoneShapes(s),
    'gb-layer-preview': previewPvShapes(s),
  };
}

export function renderBoardSvg(s: BoardViewState): string {
  const { w, h } = boardPixels(s.size);
  const x1 = px(s.size.w - 1), y1 = px(s.size.h - 1);
  let grid = '';
  for (let i = 0; i < s.size.w; i++) grid += `M${px(i)} ${px(0)}V${y1}`;
  for (let j = 0; j < s.size.h; j++) grid += `M${px(0)} ${px(j)}H${x1}`;
  const stars = starPoints(s.size).map((p) => `<circle class="gb-star" cx="${px(p.x)}" cy="${px(p.y)}" r="2.6" style="fill:#6b4f1d"/>`).join('');
  let coords = '';
  if (s.showCoords) {
    for (let i = 0; i < s.size.w; i++) coords += `<text x="${px(i)}" y="${MARGIN - 14}" style="fill:#6b4f1d;font-size:11px;text-anchor:middle">${GTP_COLUMNS_UI[i]}</text><text x="${px(i)}" y="${y1 + 20}" fill="#6b4f1d" font-size="11" text-anchor="middle">${GTP_COLUMNS_UI[i]}</text>`;
    for (let j = 0; j < s.size.h; j++) coords += `<text x="${MARGIN - 16}" y="${px(j)}" fill="#6b4f1d" font-size="11" text-anchor="middle">${s.size.h - j}</text><text x="${x1 + 17}" y="${px(j)}" fill="#6b4f1d" font-size="11" text-anchor="middle">${s.size.h - j}</text>`;
  }
  const hits = hitShapes(s);
  return `<svg class="gb" viewBox="0 0 ${w} ${h}" role="img" aria-label="${s.size.w}×${s.size.h} 围棋棋盘" xmlns="http://www.w3.org/2000/svg">` +
    `<defs><radialGradient id="${s.uid}-b" cx="35%" cy="32%" r="75%"><stop offset="0" stop-color="#5b606c"/><stop offset="1" stop-color="#0c0e13"/></radialGradient>` +
    `<radialGradient id="${s.uid}-w" cx="35%" cy="32%" r="80%"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#cdd2da"/></radialGradient></defs>` +
    `<rect class="gb-wood" width="${w}" height="${h}" rx="6" style="fill:#dcb35c"/>` +
    `<path class="gb-grid" d="${grid}" style="stroke:#6b4f1d;stroke-width:1;fill:none"/>${stars}<g class="gb-coords">${coords}</g>` +
    `<g class="gb-layer-own">${ownershipShapes(s)}</g><g class="gb-layer-hit">${hits}</g>` +
    `<g class="gb-layer-stones">${stoneShapes(s)}</g><g class="gb-layer-cand"${s.dimCandidates ? ' opacity="0.45"' : ''}>${!isPvActive(s) ? candidateShapes(s) : ''}</g>` +
    `<g class="gb-layer-marks">${markerShapes(s)}${deadStoneShapes(s)}</g><g class="gb-layer-preview">${previewPvShapes(s)}</g><g class="gb-slot-pv" data-slot="pv">${s.pvIndex !== null && s.pvIndex !== undefined ? renderPvOverlay(s, s.pvIndex) : ''}</g></svg>`;
}
