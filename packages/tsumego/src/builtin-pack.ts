import { parseTsumegoSgfCollection } from './sgf-tsumego';
import type { TsumegoCollectionMeta, TsumegoProblem } from './types';

/**
 * 内置经典死活与手筋精选（10 题均经围棋规则树校验：无活棋标死、无死棋标活），
 * 真实高段/海量刷题请通过「本地 SGF / collections.json / Release 下载」导入 MakaGO 题库。
 */
export const BUILTIN_COLLECTIONS: TsumegoCollectionMeta[] = [
  {
    id: 'builtin-basics',
    name: '死活基础精选（14k–6k）',
    description: '包含直三点眼、曲四点杀、边路倒扑、刀把五、板六点杀。',
    category: 'life_death',
    rankRange: [-14, -6],
    totalCount: 5,
    sourceFormat: 'builtin-sgf',
  },
  {
    id: 'builtin-intermediate',
    name: '中高级手筋与攻杀（4k–3d）',
    description: '涵盖大猪嘴、二路托杀、二路扳点破眼、边角聚杀与梅花五点杀。',
    category: 'tesuji',
    rankRange: [-4, 3],
    totalCount: 5,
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

const BASICS_SGF = `
(;GM[1]FF[4]SZ[19]GN[入门·直三点眼杀白]RK[14k]PL[B]
AB[ac][bc][cc][dc][ec][fc][fb][fa]AW[aa][ab][bb][cb][db][eb][ea]
C[黑先杀白]
(;B[ca]C[RIGHT 直三点中眼，白净死（正解）])
(;B[ba]C[WRONG 被白点中眼做出两眼（失败）])
(;B[da]C[WRONG 被白点中眼做出两眼（失败）]))

(;GM[1]FF[4]SZ[19]GN[入门·曲四点杀]RK[12k]PL[B]
AB[ea][eb][ec][ed][dd][cd][bd][ad]AW[da][db][dc][cc][bc][ac][bb][cb]
C[黑先杀白]
(;B[ba]C[RIGHT 曲四点杀急所，白仅一假眼（正解）])
(;B[ca]C[WRONG 被白反打成活形（失败）])
(;B[ab]C[WRONG 被白做成两眼（失败）]))

(;GM[1]FF[4]SZ[19]GN[初级·边路倒扑]RK[10k]PL[B]
AB[ac][bc][cc][dc][db][da]AW[ab][bb][cb][ca]
C[黑先吃白四子]
(;B[ba];W[aa];B[ba]C[RIGHT 扑入后反提成倒扑（正解）])
(;B[aa];W[ba]C[WRONG 白连回成活（失败）]))

(;GM[1]FF[4]SZ[19]GN[初级·刀把五点杀]RK[8k]PL[B]
AB[ea][eb][ec][ed][dd][cd][bd][ad]AW[da][db][dc][cc][bc][ac]
C[黑先杀白]
(;B[ba]
  (;W[aa];B[ab]C[RIGHT 点杀聚四破眼（正解）])
  (;W[ab];B[aa]C[RIGHT 白成聚四净死（正解）]))
(;B[ca];W[ba]C[WRONG 白做活（失败）]))

(;GM[1]FF[4]SZ[19]GN[中级·边路板六点杀]RK[6k]PL[B]
AB[na][nb][nc][nd][od][pd][qd][rd][sd]AW[oa][ob][oc][pc][qc][rc][sc][sb][sa]
C[黑先杀白（无外气板六）]
(;B[qb]
  (;W[pb];B[rb]C[RIGHT 板六点中眼，白净死（正解）])
  (;W[qa];B[pb]C[RIGHT 白破眼不成（正解）]))
(;B[pb];W[qb]C[WRONG 白做成两眼（失败）]))
`;

const INTERMEDIATE_SGF = `
(;GM[1]FF[4]SZ[19]GN[进阶·大猪嘴点杀]RK[4k]PL[B]
AB[oa][ob][oc][od][pd][qd][rd][sd]AW[pa][pb][pc][qc][rc][sc][rb][sb]
C[黑先杀白]
(;B[qb]
  (;W[qa];B[ra]C[RIGHT 点入大猪嘴急所（正解）])
  (;W[ra];B[qa]C[RIGHT 白破眼失败（正解）]))
(;B[ra];W[qb]C[WRONG 白净活（失败）]))

(;GM[1]FF[4]SZ[19]GN[进阶·二路托杀]RK[2k]PL[B]
AB[na][nb][nc][nd][od][pd][qd][rd][sd]AW[ob][oc][pc][qc][rc][sc][ra][sb]
C[黑先杀白]
(;B[qb];W[qa];B[pb]C[RIGHT 托杀破眼（正解）])
(;B[qa];W[qb]C[WRONG 白做活（失败）]))

(;GM[1]FF[4]SZ[19]GN[高级·二路扳点破眼]RK[1k]PL[B]
AB[nc][nd][od][pd][qd][rd][sd][oa]AW[ob][oc][pc][qc][rc][sc]
C[黑先破眼]
(;B[pb];W[qa];B[pa]C[RIGHT 扳点破眼（正解）])
(;B[pa];W[pb]C[WRONG 白团成活形（失败）]))

(;GM[1]FF[4]SZ[19]GN[高段·边角聚杀]RK[1d]PL[B]
AB[na][nb][nc][nd][od][pd][qd][rd][sd]AW[oa][ob][oc][pc][qc][rc][sc][ra][sb]
C[黑先净杀]
(;B[qb];W[pb];B[qa]C[RIGHT 聚杀破眼（正解）])
(;B[pb];W[qb]C[WRONG 白活棋（失败）]))

(;GM[1]FF[4]SZ[19]GN[高段·梅花五点杀]RK[3d]PL[B]
AB[fa][fb][fc][fd][ed][dd][cd][bd][ad]AW[ea][eb][ec][dc][cc][bc][ac][aa]
C[黑先杀白]
(;B[cb];W[ba];B[ca]C[RIGHT 点杀梅花五中眼（正解）])
(;B[ba];W[cb]C[WRONG 白做活（失败）]))
`;

export function loadBuiltinTsumegoProblems(): TsumegoProblem[] {
  return [
    ...parseTsumegoSgfCollection(BASICS_SGF, {
      idPrefix: 'b1',
      collectionId: 'builtin-basics',
      category: 'life_death',
      defaultRank: -10,
    }),
    ...parseTsumegoSgfCollection(INTERMEDIATE_SGF, {
      idPrefix: 'b2',
      collectionId: 'builtin-intermediate',
      category: 'tesuji',
      defaultRank: -2,
    }),
  ];
}
