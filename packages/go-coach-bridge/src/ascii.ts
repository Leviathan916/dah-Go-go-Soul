import { GTP_COLUMNS, pointToGtp, type BoardSize, type Move, type Point, type Stone } from '@dsh-go/go-core';

function hoshi(size: BoardSize): Set<string> {
  const table: Record<number, number[]> = { 19: [3, 9, 15], 13: [3, 6, 9] };
  const s = new Set<string>();
  if (size.w === 9 && size.h === 9) { for (const [x, y] of [[2, 2], [6, 2], [4, 4], [2, 6], [6, 6]]) s.add(`${x},${y}`); return s; }
  if (size.w !== size.h) return s;
  const pts = table[size.w] ?? [];
  for (const x of pts) for (const y of pts) s.add(`${x},${y}`);
  return s;
}

export interface AsciiOptions { center?: Point; radius?: number }

/**
 * 棋盘 ASCII：X=黑 O=白 .=空 +=星位，[X]=最后一手；列字母/行号与 GTP/KataGo 一致（无 I，1 在底部）。
 * 指定 center+radius 时只输出局部窗口。
 */
export function boardAscii(board: Stone[][], size: BoardSize, lastMove: Move | null, opts: AsciiOptions = {}): string {
  let x0 = 0, x1 = size.w - 1, y0 = 0, y1 = size.h - 1;
  if (opts.center && opts.radius !== undefined) {
    x0 = Math.max(0, opts.center.x - opts.radius); x1 = Math.min(size.w - 1, opts.center.x + opts.radius);
    y0 = Math.max(0, opts.center.y - opts.radius); y1 = Math.min(size.h - 1, opts.center.y + opts.radius);
  }
  const stars = hoshi(size);
  const last = lastMove?.point;
  const head = '   ' + Array.from({ length: x1 - x0 + 1 }, (_, i) => ` ${GTP_COLUMNS[x0 + i]} `).join('');
  const lines = [head];
  for (let y = y0; y <= y1; y++) {
    const label = String(size.h - y).padStart(2, ' ');
    let row = '';
    for (let x = x0; x <= x1; x++) {
      const s = board[y]![x];
      const ch = s === 'B' ? 'X' : s === 'W' ? 'O' : stars.has(`${x},${y}`) ? '+' : '.';
      row += last && last.x === x && last.y === y ? `[${ch}]` : ` ${ch} `;
    }
    lines.push(`${label} ${row} ${label}`);
  }
  lines.push(head);
  return lines.join('\n');
}

/** 窗口内的棋子坐标列表（GTP） */
export function stonesIn(board: Stone[][], size: BoardSize, center: Point, radius: number): { black: string[]; white: string[] } {
  const black: string[] = [], white: string[] = [];
  for (let y = Math.max(0, center.y - radius); y <= Math.min(size.h - 1, center.y + radius); y++)
    for (let x = Math.max(0, center.x - radius); x <= Math.min(size.w - 1, center.x + radius); x++) {
      const s = board[y]![x];
      if (s) (s === 'B' ? black : white).push(pointToGtp({ x, y }, size));
    }
  return { black, white };
}

/** 领地图：X/x = 黑强/弱占优，O/o = 白强/弱占优，. = 未定 */
export function ownershipAscii(own: number[], size: BoardSize): string {
  const head = '   ' + Array.from({ length: size.w }, (_, i) => ` ${GTP_COLUMNS[i]}`).join('');
  const lines = [head];
  for (let y = 0; y < size.h; y++) {
    let row = '';
    for (let x = 0; x < size.w; x++) {
      const o = own[y * size.w + x]!;
      row += ' ' + (o > 0.7 ? 'X' : o > 0.3 ? 'x' : o < -0.7 ? 'O' : o < -0.3 ? 'o' : '.');
    }
    lines.push(String(size.h - y).padStart(2, ' ') + ' ' + row);
  }
  return lines.join('\n');
}

const ZONE_NAMES = [['左上角', '上边', '右上角'], ['左边', '中腹', '右边'], ['左下角', '下边', '右下角']] as const;

export interface ZoneSummary { zone: string; blackNetPoints: number; contestedPct: number }
export interface OwnershipSummary {
  blackPoints: number; whitePoints: number; undecidedPoints: number;
  /** 全盘 ownership 之和：黑方预期实地（不含贴目） */
  netBlackPoints: number;
  zones: ZoneSummary[];
}

/** 把 361 个 ownership 压缩成 3x3 区域摘要，供 LLM 阅读 */
export function summarizeOwnership(own: number[], size: BoardSize): OwnershipSummary {
  const acc = Array.from({ length: 9 }, () => ({ sum: 0, n: 0, contested: 0 }));
  let b = 0, w = 0, u = 0, net = 0;
  for (let y = 0; y < size.h; y++) for (let x = 0; x < size.w; x++) {
    const o = own[y * size.w + x]!;
    net += o;
    if (o > 0.3) b++; else if (o < -0.3) w++; else u++;
    const z = acc[Math.min(2, Math.floor((y * 3) / size.h)) * 3 + Math.min(2, Math.floor((x * 3) / size.w))]!;
    z.sum += o; z.n++; if (Math.abs(o) < 0.3) z.contested++;
  }
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return {
    blackPoints: b, whitePoints: w, undecidedPoints: u, netBlackPoints: r1(net),
    zones: acc.map((z, i) => ({
      zone: ZONE_NAMES[Math.floor(i / 3)]![i % 3]!, blackNetPoints: r1(z.sum), contestedPct: Math.round((z.contested / Math.max(1, z.n)) * 100),
    })),
  };
}
