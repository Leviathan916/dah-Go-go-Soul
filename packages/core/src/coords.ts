import type { BoardSize, MovePoint, Point } from './types';

const SGF_ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** GTP / KataGo 列字母：跳过 I */
export const GTP_COLUMNS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ';

export function inBounds(p: Point, size: BoardSize): boolean {
  return Number.isInteger(p.x) && Number.isInteger(p.y) && p.x >= 0 && p.y >= 0 && p.x < size.w && p.y < size.h;
}

export function pointToSgf(p: MovePoint): string {
  return p ? SGF_ALPHABET[p.x]! + SGF_ALPHABET[p.y]! : '';
}

/** 返回 null = pass，undefined = 非法坐标 */
export function sgfToPoint(s: string, size: BoardSize): MovePoint | undefined {
  if (s === '') return null;
  if (s.length !== 2) return undefined;
  if (s === 'tt' && size.w <= 19 && size.h <= 19) return null;
  const p = { x: SGF_ALPHABET.indexOf(s[0]!), y: SGF_ALPHABET.indexOf(s[1]!) };
  return inBounds(p, size) ? p : undefined;
}

export function pointToGtp(p: MovePoint, size: BoardSize): string {
  return p ? `${GTP_COLUMNS[p.x]}${size.h - p.y}` : 'pass';
}

/** 返回 null = pass，undefined = 非法坐标；大小写不敏感，拒绝列字母 I */
export function gtpToPoint(s: string, size: BoardSize): MovePoint | undefined {
  const t = s.trim().toUpperCase();
  if (t === 'PASS') return null;
  const m = /^([A-HJ-Z])(\d{1,2})$/.exec(t);
  if (!m) return undefined;
  const p = { x: GTP_COLUMNS.indexOf(m[1]!), y: size.h - Number(m[2]) };
  return inBounds(p, size) ? p : undefined;
}

/** 展开 SGF 点列表，支持压缩矩形 "aa:cc"；非法点被忽略 */
export function expandPointList(values: string[], size: BoardSize): Point[] {
  const out: Point[] = [];
  for (const v of values) {
    const [a, b] = v.split(':');
    const p1 = sgfToPoint(a ?? '', size);
    if (!p1) continue;
    const p2 = b === undefined ? undefined : sgfToPoint(b, size);
    if (!p2) { out.push(p1); continue; }
    for (let y = Math.min(p1.y, p2.y); y <= Math.max(p1.y, p2.y); y++)
      for (let x = Math.min(p1.x, p2.x); x <= Math.max(p1.x, p2.x); x++) out.push({ x, y });
  }
  return out;
}
