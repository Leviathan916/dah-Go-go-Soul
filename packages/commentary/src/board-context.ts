import { gtpToPoint, positionStones, type BoardSize, type Color, type Game, type GameNode, type MovePoint } from '@gosoul/core';

export interface PointContextSummary {
  region: string;
  lineLabel: string;
  surroundings: string;
}

export interface MoveBoardContext {
  actualRegion: string;
  actualContext: string;
  recommendedRegion?: string;
  recommendedContext?: string;
}

function edgeDistance(x: number, y: number, size: BoardSize): number {
  return Math.min(x, size.w - 1 - x, y, size.h - 1 - y) + 1;
}

function regionName(x: number, y: number, size: BoardSize): string {
  const w3 = size.w / 3;
  const h3 = size.h / 3;
  const col = x < w3 ? '左' : x >= size.w - w3 ? '右' : '中';
  const row = y < h3 ? '上' : y >= size.h - h3 ? '下' : '中';
  if (col === '中' && row === '中') return '中腹';
  if (col !== '中' && row !== '中') return `${col}${row}角`;
  if (row === '上') return '上边';
  if (row === '下') return '下边';
  if (col === '左') return '左边';
  return '右边';
}

function lineText(line: number): string {
  if (line === 1) return '一路';
  if (line === 2) return '二路';
  if (line === 3) return '三线';
  if (line === 4) return '四线';
  return '高位';
}

/**
 * 纯规则提取某着点在当前盘面上的区域、线位与周边棋子语境（零幻觉）。
 */
export function describeBoardPoint(
  game: Game,
  beforeNode: GameNode,
  point: MovePoint,
  player: Color,
): PointContextSummary {
  const size = game.info.size;
  if (!point) {
    return { region: '全局', lineLabel: '停一手', surroundings: '选择停一手' };
  }
  const region = regionName(point.x, point.y, size);
  const lineLabel = lineText(edgeDistance(point.x, point.y, size));
  const pos = game.positionAt(beforeNode);

  let ownNear = 0;
  let oppNear = 0;
  let ownAdjacent = 0;
  let oppAdjacent = 0;

  for (const st of positionStones(pos)) {
    const dx = Math.abs(st.point.x - point.x);
    const dy = Math.abs(st.point.y - point.y);
    const dist = Math.max(dx, dy);
    const manhattan = dx + dy;
    if (dist === 0 || dist > 2) continue;
    if (st.color === player) {
      ownNear++;
      if (manhattan === 1) ownAdjacent++;
    } else {
      oppNear++;
      if (manhattan === 1) oppAdjacent++;
    }
  }

  let surroundings = '空旷大场附近';
  if (oppAdjacent > 0 && ownAdjacent > 0) surroundings = '双方紧邻接触战';
  else if (oppAdjacent > 0) surroundings = '紧贴对方棋子（靠/扳/断等接触战）';
  else if (oppNear > 0 && ownNear > 0) surroundings = '附近已有黑白交锋';
  else if (oppNear > 0) surroundings = '靠近对方阵地（挂角/打入/逼近）';
  else if (ownNear > 0) surroundings = '靠近己方棋子（拆边/补强/围空）';

  return { region, lineLabel, surroundings };
}

export function describeMoveContext(
  game: Game,
  beforeNode: GameNode,
  actualPoint: MovePoint,
  recommendedGtp: string | null,
  player: Color,
): MoveBoardContext {
  const actual = describeBoardPoint(game, beforeNode, actualPoint, player);
  const recPt = recommendedGtp ? gtpToPoint(recommendedGtp, game.info.size) : undefined;
  const rec = recPt !== undefined ? describeBoardPoint(game, beforeNode, recPt, player) : undefined;

  return {
    actualRegion: `${actual.region}${actual.lineLabel}`,
    actualContext: actual.surroundings,
    ...(rec ? { recommendedRegion: `${rec.region}${rec.lineLabel}`, recommendedContext: rec.surroundings } : {}),
  };
}
