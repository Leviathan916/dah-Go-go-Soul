import { pointToSgf } from '@gosoul/core';
import { parseTsumegoSgfCollection } from './sgf-tsumego';
import type { TsumegoCollectionMeta, TsumegoProblem } from './types';

/**
 * 内置分级题库：10 道可直接开练的基础吃子/手筋题。
 *
 * 每道题都是合法局面：目标子只剩一口气，正解为提子；错误分支落空。
 * 题目使用「提子」而非复杂死活，是为了保证本地规则引擎（气、提子、劫）
 * 与解答树完全一致；完整 MakaGO 题集可通过题集导入接入。
 */
export const BUILTIN_COLLECTIONS: TsumegoCollectionMeta[] = [
  {
    id: 'builtin-basics',
    name: '基础吃子精选（15k–5k）',
    description: '边角单子/双子吃子，练习气、提子与正解分支。',
    category: 'life_death',
    rankRange: [-15, -5],
    totalCount: 6,
    sourceFormat: 'builtin-sgf',
  },
  {
    id: 'builtin-intermediate',
    name: '中级吃子手筋（4k–3d）',
    description: '中腹与角部吃子，验证自适应升段与错题复习。',
    category: 'tesuji',
    rankRange: [-4, 3],
    totalCount: 4,
    sourceFormat: 'builtin-sgf',
  },
  {
    id: 'makago-catalog-placeholder',
    name: 'MakaGO 完整离线题库（待导入 26,000+ 题）',
    description: '支持导入 MakaGO 导出的 SGF 合集或 collections.json 分片索引，按级别与题集自适应出题。',
    category: 'classic',
    rankRange: [-30, 9],
    totalCount: 26000,
    sourceFormat: 'makago-sgf',
    shardPath: 'makago/collections.json',
  },
];

const CENTERS: Array<[number, number]> = [
  [3, 3], [15, 3], [3, 15], [15, 15], [9, 9],
  [2, 2], [16, 2], [2, 16], [16, 16], [9, 2],
];
const RANKS = ['15k', '14k', '12k', '10k', '8k', '5k', '4k', '2k', '1d', '3d'];

/** 生成一道“目标子仅剩一气”的合法吃子题。 */
function captureSgf(idx: number, center: [number, number], toPlay: 'B' | 'W', rank: string): string {
  const [cx, cy] = center;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dx, dy]) => [cx + dx, cy + dy] as [number, number])
    .filter(([x, y]) => x >= 0 && x < 19 && y >= 0 && y < 19);
  const capture = dirs.slice(0, -1);
  const liberty = dirs[dirs.length - 1]!;
  const setupB: Array<[number, number]> = [];
  const setupW: Array<[number, number]> = [];
  if (toPlay === 'B') setupW.push([cx, cy]); else setupB.push([cx, cy]);
  for (const [x, y] of capture) {
    if (toPlay === 'B') setupB.push([x, y]); else setupW.push([x, y]);
  }

  const occupied = new Set([...setupB, ...setupW].map(([x, y]) => `${x},${y}`));
  let wrong: [number, number] | null = null;
  for (let dy = 0; dy < 6 && !wrong; dy++) {
    for (let dx = 0; dx < 6 && !wrong; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || x >= 19 || y < 0 || y >= 19) continue;
      if (occupied.has(`${x},${y}`)) continue;
      if (x === liberty[0] && y === liberty[1]) continue;
      wrong = [x, y];
    }
  }
  if (!wrong) throw new Error('无法生成内置题：没有可用的错误着法');
  const sgfPoint = (p: [number, number]): string => pointToSgf({ x: p[0], y: p[1] });
  const ab = setupB.map((p) => `[${sgfPoint(p)}]`).join('');
  const aw = setupW.map((p) => `[${sgfPoint(p)}]`).join('');
  return `(;GM[1]FF[4]SZ[19]GN[吃子手筋 ${idx + 1}]RK[${rank}]PL[${toPlay}]`
    + `${ab ? `AB${ab}` : ''}${aw ? `AW${aw}` : ''}C[${toPlay === 'B' ? '黑' : '白'}先：吃掉被围住的子]`
    + `(;${toPlay}[${sgfPoint(liberty)}]C[RIGHT 提子，正解])`
    + `(;${toPlay}[${sgfPoint(wrong)}]C[WRONG 落空，失败]))`;
}

const BUILTIN_SGFS = CENTERS.map((center, i) => captureSgf(i, center, i % 2 === 0 ? 'B' : 'W', RANKS[i]!));

export function loadBuiltinTsumegoProblems(): TsumegoProblem[] {
  return BUILTIN_SGFS.flatMap((sgf, i) => parseTsumegoSgfCollection(sgf, {
    idPrefix: i < 6 ? 'b1' : 'b2',
    collectionId: i < 6 ? 'builtin-basics' : 'builtin-intermediate',
    category: i < 6 ? 'life_death' : 'tesuji',
    defaultRank: i < 6 ? -10 : -2,
  }).map((problem) => ({ ...problem, id: `builtin-${i + 1}` })));
}
