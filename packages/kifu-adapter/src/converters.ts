import { gtpToPoint, pointToSgf, type Color, type Point } from '@gosoul/core';
import { KifuAdapterError } from './types';

const SGF_COLS = 'abcdefghijklmnopqrs';

function esc(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/\]/g, '\\]');
}

function toSgfCoord(x: number, y: number, size = 19): string {
  if (x < 0 || x >= size || y < 0 || y >= size) return '';
  return `${SGF_COLS[x] ?? ''}${SGF_COLS[y] ?? ''}`;
}

/**
 * 将东洋/野狐/Tygem `.gib` 棋谱文本转换为标准 SGF。
 */
export function gibToSgf(gibText: string): string {
  const lines = gibText.split(/\r?\n/);
  let black = '';
  let white = '';
  let rankB = '';
  let rankW = '';
  let result = '';
  let komi = 6.5;
  let size = 19;
  const moves: Array<{ color: Color; coord: string }> = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const bMatch = line.match(/GAMEBLACKNAME=([^\\]+)/);
    if (bMatch) black = bMatch[1]!.replace(/\([^)]*\)/g, '').trim();
    const wMatch = line.match(/GAMEWHITENAME=([^\\]+)/);
    if (wMatch) white = wMatch[1]!.replace(/\([^)]*\)/g, '').trim();
    const rbMatch = line.match(/GAMEBLACKLEVEL=([^\\]+)/);
    if (rbMatch) rankB = rbMatch[1]!.trim();
    const rwMatch = line.match(/GAMEWHITELEVEL=([^\\]+)/);
    if (rwMatch) rankW = rwMatch[1]!.trim();
    const resMatch = line.match(/GAMERESULT=([^\\]+)/);
    if (resMatch) result = resMatch[1]!.trim();
    const komiMatch = line.match(/GAMEGONGJE=(\d+)/);
    if (komiMatch) komi = Number(komiMatch[1]) / 10;
    const szMatch = line.match(/BOARDTYPE=(\d+)/);
    if (szMatch && Number(szMatch[1]) > 4 && Number(szMatch[1]) <= 19) size = Number(szMatch[1]);

    // STO 0 <step> <1=Black|2=White> <x> <y>
    const sto = line.match(/^STO\s+\d+\s+\d+\s+([12])\s+(-?\d+)\s+(-?\d+)/);
    if (sto) {
      const color: Color = sto[1] === '1' ? 'B' : 'W';
      const x = Number(sto[2]);
      const y = Number(sto[3]);
      const coord = x >= 0 && y >= 0 ? toSgfCoord(x, y, size) : '';
      moves.push({ color, coord });
    }
  }

  if (moves.length === 0) {
    throw new KifuAdapterError('INVALID_KIFU', 'GIB 文件中未找到有效着法（STO 记录）');
  }

  const header = [
    '(;GM[1]FF[4]CA[UTF-8]AP[gosoul-kifu-adapter:0.4]',
    `SZ[${size}]`,
    `KM[${komi}]`,
    black ? `PB[${esc(black)}]` : '',
    white ? `PW[${esc(white)}]` : '',
    rankB ? `BR[${esc(rankB)}]` : '',
    rankW ? `WR[${esc(rankW)}]` : '',
    result ? `RE[${esc(result)}]` : '',
  ].filter(Boolean).join('');

  const body = moves.map((m) => `;${m.color}[${m.coord}]`).join('');
  return `${header}${body})`;
}

/**
 * 将新浪/WBaduk `.ngf` 棋谱文本转换为标准 SGF。
 */
export function ngfToSgf(ngfText: string): string {
  const lines = ngfText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 10) {
    throw new KifuAdapterError('INVALID_KIFU', 'NGF 棋谱内容过短');
  }
  const size = Math.max(5, Math.min(19, Number(lines[1]) || 19));
  const white = lines[2]?.split(/\s+/)[0] ?? '';
  const black = lines[3]?.split(/\s+/)[0] ?? '';
  const komi = Number(lines[7]) || 6.5;
  const resultRaw = lines[10] ?? '';
  const moves: Array<{ color: Color; coord: string }> = [];

  for (const line of lines) {
    // NGF: PM + 4 digits + color at index 4 + x/y at index 5/6.
    // Coordinates are A=0..T=19; SGF uses the same alphabet (including i).
    if (!line.startsWith('PM') || line.length < 7) continue;
    // Some NGF writers use PM + 2 digits + color (color at 4),
    // others use PM + 4 digits + color (color at 6). Accept both.
    const colorIndex = line[4] === 'B' || line[4] === 'W' ? 4 : (line[6] === 'B' || line[6] === 'W' ? 6 : -1);
    if (colorIndex < 0 || line.length < colorIndex + 3) continue;
    const color = line[colorIndex];
    const x = line.charCodeAt(colorIndex + 1) - 65;
    const y = line.charCodeAt(colorIndex + 2) - 65;
    const coord = toSgfCoord(x, y, size);
    if (coord) moves.push({ color: color as Color, coord });
  }

  if (moves.length === 0) {
    throw new KifuAdapterError('INVALID_KIFU', 'NGF 文件中未找到有效着法（PM 记录）');
  }

  const header = [
    '(;GM[1]FF[4]CA[UTF-8]AP[gosoul-kifu-adapter:0.4]',
    `SZ[${size}]KM[${komi}]`,
    black ? `PB[${esc(black)}]` : '',
    white ? `PW[${esc(white)}]` : '',
    resultRaw ? `RE[${esc(resultRaw)}]` : '',
  ].filter(Boolean).join('');

  return `${header}${moves.map((m) => `;${m.color}[${m.coord}]`).join('')})`;
}

export interface GenericKifuJson {
  black?: string;
  white?: string;
  blackName?: string;
  whiteName?: string;
  rankBlack?: string;
  rankWhite?: string;
  result?: string;
  komi?: number;
  rules?: string;
  size?: number;
  moves?: Array<string | { color?: string; x?: number; y?: number; gtp?: string; sgf?: string }>;
}

/**
 * 将野狐/弈客/通用分享接口 JSON 着法结构转换为标准 SGF。
 */
export function jsonMovesToSgf(data: GenericKifuJson): string {
  const size = Math.max(5, Math.min(19, Number(data.size) || 19));
  const black = (data.black ?? data.blackName ?? '').trim();
  const white = (data.white ?? data.whiteName ?? '').trim();
  const komi = typeof data.komi === 'number' && Number.isFinite(data.komi) ? data.komi : 7.5;
  const rules = (data.rules ?? 'chinese').trim();
  const rawMoves = Array.isArray(data.moves) ? data.moves : [];
  if (rawMoves.length === 0) {
    throw new KifuAdapterError('INVALID_KIFU', 'JSON 棋谱缺少 moves 着法数组');
  }

  const parsedMoves: Array<{ color: Color; coord: string }> = [];
  rawMoves.forEach((item, idx) => {
    const defaultColor: Color = idx % 2 === 0 ? 'B' : 'W';
    if (typeof item === 'string') {
      const m = item.match(/^([BW])\[([a-s]{0,2})\]$/i);
      if (m) {
        parsedMoves.push({ color: m[1]!.toUpperCase() as Color, coord: m[2]!.toLowerCase() });
        return;
      }
      const pt = gtpToPoint(item, { w: size, h: size });
      if (pt !== undefined) {
        parsedMoves.push({ color: defaultColor, coord: pointToSgf(pt) });
      }
      return;
    }
    const color: Color = item.color?.toUpperCase() === 'W' ? 'W' : item.color?.toUpperCase() === 'B' ? 'B' : defaultColor;
    if (typeof item.sgf === 'string') {
      parsedMoves.push({ color, coord: item.sgf.toLowerCase() });
    } else if (typeof item.gtp === 'string') {
      const pt = gtpToPoint(item.gtp, { w: size, h: size });
      if (pt !== undefined) parsedMoves.push({ color, coord: pointToSgf(pt) });
    } else if (typeof item.x === 'number' && typeof item.y === 'number') {
      const pt: Point = { x: item.x, y: item.y };
      parsedMoves.push({ color, coord: toSgfCoord(pt.x, pt.y, size) });
    }
  });

  if (parsedMoves.length === 0) {
    throw new KifuAdapterError('INVALID_KIFU', '无法从 JSON moves 解析出有效落子');
  }

  const header = [
    '(;GM[1]FF[4]CA[UTF-8]AP[gosoul-kifu-adapter:0.4]',
    `SZ[${size}]KM[${komi}]RU[${esc(rules)}]`,
    black ? `PB[${esc(black)}]` : '',
    white ? `PW[${esc(white)}]` : '',
    data.rankBlack ? `BR[${esc(data.rankBlack)}]` : '',
    data.rankWhite ? `WR[${esc(data.rankWhite)}]` : '',
    data.result ? `RE[${esc(data.result)}]` : '',
  ].filter(Boolean).join('');

  return `${header}${parsedMoves.map((m) => `;${m.color}[${m.coord}]`).join('')})`;
}

/**
 * 从分享页 HTML 或内联脚本中提取嵌套的 SGF 文本。
 */
export function extractSgfFromHtml(html: string): string | null {
  const unescaped = html
    .replace(/\\n/g, '\n')
    .replace(/\\"/g, '"')
    .replace(/\\\//g, '/');
  const idx = unescaped.indexOf('(;');
  if (idx < 0) return null;
  // 平衡括号提取完整 SGF 树
  let depth = 0;
  let inBracket = false;
  for (let i = idx; i < unescaped.length; i++) {
    const ch = unescaped[i]!;
    if (ch === '\\' && inBracket) { i++; continue; }
    if (ch === '[' && !inBracket) { inBracket = true; continue; }
    if (ch === ']' && inBracket) { inBracket = false; continue; }
    if (inBracket) continue;
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return unescaped.slice(idx, i + 1);
    }
  }
  return null;
}
