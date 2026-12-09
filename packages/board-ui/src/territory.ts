import type { BoardSize, Color, Point, Stone } from '@gosoul/core';

export interface TerritoryAssessment {
  /** 死子标记矩阵 deadStones[y][x] === true 表示该点棋子判定为死子 */
  deadStones: boolean[][];
  /** 交叉点归属矩阵 owner[y][x] = 'B' | 'W' | null */
  owner: (Color | null)[][];
  blackTerritory: number;
  whiteTerritory: number;
  deadBlack: number;
  deadWhite: number;
  blackLivingStones: number;
  whiteLivingStones: number;
  /** 双方活棋之间的中立空点，按 2002 中国规则各得一半 */
  neutralPoints: number;
  /** 按当前规则（中国数子 vs 日韩数目）计算的总目数/子数 */
  /** 日韩数目法下的俘子总计（提子 + 棋盘死子） */
  blackPrisoners: number;
  whitePrisoners: number;
  blackScore: number;
  whiteScore: number;
  /** 正数表示黑领先，负数表示白领先（已扣除 komi） */
  lead: number;
  scoringMode: 'area' | 'territory';
}

const DIRS: readonly Point[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

/**
 * 基于围棋连通块规则 + KataGo 领地归属（ownership）标记死子并统计双方目数。
 * 同一块棋（4-邻域连通）作为一个整体判定死活，避免半块棋被标死的棋理错误。
 */
export function assessTerritory(params: {
  size: BoardSize;
  board: Stone[][];
  ownership: number[];
  rules: string;
  komi: number;
  captures: { B: number; W: number };
}): TerritoryAssessment {
  const { size, board, ownership, rules, komi, captures } = params;
  const { w, h } = size;
  const deadStones: boolean[][] = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
  const visited: boolean[][] = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
  const owner: (Color | null)[][] = Array.from({ length: h }, () => Array<Color | null>(w).fill(null));

  let deadBlack = 0;
  let deadWhite = 0;
  let blackLivingStones = 0;
  let whiteLivingStones = 0;

  // 空盘没有可争夺的死活/领地；KataGo 的 ownership 在空盘上仍会有轻微正偏，
  // 不能把这种噪声解释成十几目黑地。
  const stoneCount = board.reduce((n, row) => n + row.filter(Boolean).length, 0);
  if (stoneCount === 0) {
    const r = rules.toLowerCase();
    const scoringMode: 'area' | 'territory' = r === 'japanese' || r === 'korean' ? 'territory' : 'area';
    return {
      deadStones, owner, blackTerritory: 0, whiteTerritory: 0, deadBlack: 0, deadWhite: 0,
      blackLivingStones: 0, whiteLivingStones: 0, neutralPoints: 0, blackPrisoners: captures.B, whitePrisoners: captures.W, blackScore: 0, whiteScore: 0, lead: -komi, scoringMode,
    };
  }

  // 1. 按围棋连通块判定整块棋的死活
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const color = board[y]?.[x];
      if (!color || visited[y]![x]) continue;
      const group: Point[] = [];
      const stack: Point[] = [{ x, y }];
      visited[y]![x] = true;
      let sumOwn = 0;

      while (stack.length > 0) {
        const cur = stack.pop()!;
        group.push(cur);
        sumOwn += ownership[cur.y * w + cur.x] ?? 0;
        for (const d of DIRS) {
          const nx = cur.x + d.x;
          const ny = cur.y + d.y;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          if (!visited[ny]![nx] && board[ny]?.[nx] === color) {
            visited[ny]![nx] = true;
            stack.push({ x: nx, y: ny });
          }
        }
      }

      const avgOwn = sumOwn / Math.max(1, group.length);
      const isDead = (color === 'B' && avgOwn < -0.32) || (color === 'W' && avgOwn > 0.32);
      if (isDead) {
        for (const pt of group) {
          deadStones[pt.y]![pt.x] = true;
          owner[pt.y]![pt.x] = color === 'B' ? 'W' : 'B';
        }
        if (color === 'B') deadBlack += group.length;
        else deadWhite += group.length;
      } else {
        if (color === 'B') blackLivingStones += group.length;
        else whiteLivingStones += group.length;
      }
    }
  }

  // 2. 统计空点归属（含死子所在交叉点）
  let blackTerritory = deadWhite;
  let whiteTerritory = deadBlack;
  let neutralPoints = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (board[y]?.[x]) continue;
      const o = ownership[y * w + x] ?? 0;
      if (o > 0.25) {
        owner[y]![x] = 'B';
        blackTerritory++;
      } else if (o < -0.25) {
        owner[y]![x] = 'W';
        whiteTerritory++;
      } else if (blackLivingStones > 0 && whiteLivingStones > 0) {
        // 中国围棋竞赛规则（2002）数子法：双方活棋之间的空点各得一半。
        neutralPoints++;
      }
    }
  }

  // 3. 按规则计分（日韩/AGA按目，中国/新规则按子空皆地）
  const r = rules.toLowerCase();
  const scoringMode: 'area' | 'territory' = r === 'japanese' || r === 'korean' ? 'territory' : 'area';

  const blackPrisoners = captures.B + deadWhite;
  const whitePrisoners = captures.W + deadBlack;
  let blackScore = 0;
  let whiteScore = 0;
  if (scoringMode === 'area') {
    blackScore = blackLivingStones + blackTerritory + neutralPoints / 2;
    whiteScore = whiteLivingStones + whiteTerritory + neutralPoints / 2;
  } else {
    // 日韩规则：空地 + 提子 + 死子（公气不计目）。
    // deadWhite/deadBlack 的交叉点已计入 blackTerritory/whiteTerritory，
    // 作为“死子 Prisoner”还要再加一次（日韩数目规则）。
    blackScore = blackTerritory + blackPrisoners;
    whiteScore = whiteTerritory + whitePrisoners;
  }

  const lead = blackScore - whiteScore - komi;
  return {
    deadStones,
    owner,
    blackTerritory,
    whiteTerritory,
    deadBlack,
    deadWhite,
    blackLivingStones,
    whiteLivingStones,
    neutralPoints,
    blackPrisoners,
    whitePrisoners,
    blackScore,
    whiteScore,
    lead,
    scoringMode,
  };
}
