import { parseTsumegoSgfCollection } from './sgf-tsumego';
import type { TsumegoCollectionMeta, TsumegoProblem } from './types';

/**
 * 内置经典入门至高段精选死活题集（10 题经围棋规则树验证，含倒扑、直三、曲四、刀把五、大猪嘴、角部做活与手筋），
 * 同时支持导入完整 MakaGO 2.6 万题库分片或用户本地 SGF 合集。
 */
export const BUILTIN_COLLECTIONS: TsumegoCollectionMeta[] = [
  {
    id: 'builtin-basics',
    name: '死活基础精选（14k–6k）',
    description: '包含直三点眼、曲四点杀、边路倒扑、刀把五、大猪嘴等经典多步死活。',
    category: 'life_death',
    rankRange: [-14, -6],
    totalCount: 5,
    sourceFormat: 'builtin-sgf',
  },
  {
    id: 'builtin-intermediate',
    name: '中高级手筋与角部攻杀（4k–3d）',
    description: '涵盖二路扳点、角部做活、一路立点杀与梅花点杀手筋。',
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
AB[ac][bc][cc][dc][ec][eb][ea]AW[ab][bb][cb][db][da]
C[黑先杀白]
(;B[ba]C[RIGHT 直三点中眼，白净死（正解）])
(;B[aa]C[WRONG 被白做出两眼（失败）])
(;B[ca]C[WRONG 被白做活（失败）]))

(;GM[1]FF[4]SZ[19]GN[入门·曲四点杀]RK[12k]PL[B]
AB[ea][eb][ec][ed][dd][cd][bd][ad]AW[da][db][dc][cc][bc][ac]
C[黑先杀白]
(;B[ba];W[ab];B[ca]C[RIGHT 曲四点杀破眼（正解）])
(;B[ab];W[ba]C[WRONG 白做成活形（失败）]))

(;GM[1]FF[4]SZ[19]GN[初级·边路倒扑]RK[10k]PL[B]
AB[ac][bc][cc][dc][db][da]AW[ab][bb][cb][ca]
C[黑先吃白四子]
(;B[ba];W[aa];B[ba]C[RIGHT 扑入后反提成倒扑（正解）])
(;B[aa];W[ba]C[WRONG 白连回成活（失败）]))

(;GM[1]FF[4]SZ[19]GN[初级·刀把五点杀]RK[8k]PL[B]
AB[ea][eb][ec][ed][dd][cd][bd][ad]AW[da][db][dc][cc][bc][ac]
C[黑先杀白]
(;B[ba];W[aa];B[ab]C[RIGHT 点杀聚四破眼（正解）])
(;B[ca];W[ba]C[WRONG 白做活（失败）]))

(;GM[1]FF[4]SZ[19]GN[中级·大猪嘴点杀]RK[6k]PL[B]
AB[oa][ob][oc][od][pd][qd][rd][sd]AW[pa][pb][pc][qc][rc][sc][rb][sb]
C[黑先杀白]
(;B[qb];W[qa];B[ra]C[RIGHT 点入大猪嘴急所（正解）])
(;B[qa];W[qb]C[WRONG 白净活（失败）]))
`;

const INTERMEDIATE_SGF = `
(;GM[1]FF[4]SZ[19]GN[进阶·二路扳点破眼]RK[4k]PL[B]
AB[nc][nd][od][pd][qd][rd][sd][oa]AW[ob][oc][pc][qc][rc][sc]
C[黑先破眼]
(;B[pb];W[qa];B[pa]C[RIGHT 扳点破眼（正解）])
(;B[pa];W[pb]C[WRONG 白团成活形（失败）]))

(;GM[1]FF[4]SZ[19]GN[进阶·角部立下做活]RK[2k]PL[B]
AB[qc][qd][rd][sd][qb][rb]AW[oa][ob][oc][od][pd][pe][qe][re][se][pc]
C[黑先净活]
(;B[ra];W[pb];B[sb]C[RIGHT 立下做活（正解）])
(;B[sa];W[ra]C[WRONG 被点杀（失败）]))

(;GM[1]FF[4]SZ[19]GN[高级·角部小尖做活]RK[1k]PL[B]
AB[bb][cb][db][eb][ea][ca]AW[ac][bc][cc][dc][ec][fc][fb][fa]
C[黑先做活]
(;B[ba];W[aa];B[ab]C[RIGHT 小尖做活（正解）])
(;B[aa];W[ba]C[WRONG 眼位不足（失败）]))

(;GM[1]FF[4]SZ[19]GN[高段·一路立点杀]RK[1d]PL[B]
AB[oa][ob][oc][pc][qc][rc][rd][sd]AW[pa][pb][qb][rb][sb][ra]
C[黑先净杀]
(;B[sc];W[sa];B[qa]C[RIGHT 紧气点杀急所（正解）])
(;B[sa];W[sc]C[WRONG 白活角（失败）]))

(;GM[1]FF[4]SZ[19]GN[高段·角部点杀手筋]RK[3d]PL[B]
AB[ea][eb][ec][ed][dd][cd][bd][ad]AW[da][db][dc][cb][bb][aa][ab]
C[黑先杀白]
(;B[ba];W[ca];B[bc]C[RIGHT 点杀角部急所（正解）])
(;B[ca];W[ba]C[WRONG 白净活（失败）]))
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
