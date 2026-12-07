import type { BoardSize } from '@dsh-go/go-core';

export const CELL = 32;
export const MARGIN = 30;

export const px = (i: number): number => MARGIN + i * CELL;
export const boardPixels = (size: BoardSize): { w: number; h: number } => ({
  w: (size.w - 1) * CELL + 2 * MARGIN,
  h: (size.h - 1) * CELL + 2 * MARGIN,
});

export const escapeXml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function starPoints(size: BoardSize): { x: number; y: number }[] {
  if (size.w === 9 && size.h === 9) return [{ x: 2, y: 2 }, { x: 6, y: 2 }, { x: 4, y: 4 }, { x: 2, y: 6 }, { x: 6, y: 6 }];
  const table: Record<number, number[]> = { 19: [3, 9, 15], 13: [3, 6, 9] };
  const pts = size.w === size.h ? table[size.w] ?? [] : [];
  return pts.flatMap((x) => pts.map((y) => ({ x, y })));
}
