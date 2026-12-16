import {
  expandPointList,
  parseSgfCollection,
  sgfToPoint,
  type BoardSize,
  type Color,
  type Point,
  type RawNode,
} from '@gosoul/core';
import {
  formatRank,
  parseRankLabel,
  type RankNumber,
  type TsumegoCategory,
  type TsumegoCollectionMeta,
  type TsumegoNode,
  type TsumegoProblem,
  type TsumegoViewport,
} from './types';

const CORRECT_RE = /\b(right|correct|solved)\b|正解|正确|过关/i;
const WRONG_RE = /\b(wrong|fail|failed|incorrect)\b|失败|错误|不对/i;

function parseSize(raw: string | undefined): BoardSize {
  if (!raw) return { w: 19, h: 19 };
  const parts = raw.split(':');
  const w = Math.max(5, Math.min(19, Number(parts[0]) || 19));
  const h = Math.max(5, Math.min(19, Number(parts[1] ?? parts[0]) || w));
  return { w, h };
}

function buildTree(
  raw: RawNode,
  size: BoardSize,
  seqRef: { n: number },
  allPoints: Point[],
): TsumegoNode {
  const id = `tn-${++seqRef.n}`;
  let move: TsumegoNode['move'] = null;
  if (raw.props.B?.[0] !== undefined) {
    const pt = sgfToPoint(raw.props.B[0], size);
    if (pt !== undefined) {
      move = { color: 'B', point: pt };
      if (pt) allPoints.push(pt);
    }
  } else if (raw.props.W?.[0] !== undefined) {
    const pt = sgfToPoint(raw.props.W[0], size);
    if (pt !== undefined) {
      move = { color: 'W', point: pt };
      if (pt) allPoints.push(pt);
    }
  }

  const comment = (raw.props.C ?? []).join('\n').trim();
  const children = raw.children.map((c) => buildTree(c, size, seqRef, allPoints));

  const explicitWrong = WRONG_RE.test(comment) || !!raw.props.WV || !!raw.props.BM;
  const explicitCorrect = !explicitWrong && (CORRECT_RE.test(comment) || !!raw.props.TE || !!raw.props.IT);

  const hasCorrectChild = children.some((c) => c.isCorrect);
  const isTerminalSuccess = explicitCorrect && children.length === 0;
  // 若无任何显式正解标签的旧 SGF，将首条主干无错叶子视为正解（兼容极简 SGF）
  const isCorrect = !explicitWrong && (explicitCorrect || hasCorrectChild);
  const isWrong = explicitWrong || (children.length === 0 && !explicitCorrect && comment.length > 0 && WRONG_RE.test(comment));

  return {
    id,
    move,
    comment,
    isCorrect,
    isTerminalSuccess,
    isWrong,
    children,
  };
}

/** 兼容没有显式 RIGHT 标签的极简 SGF：若整棵树没有任何 isCorrect，则默认主线（每层第 0 子节点）为正解 */
function ensureFallbackMainline(root: TsumegoNode): void {
  const anyCorrect = (n: TsumegoNode): boolean => n.isCorrect || n.children.some(anyCorrect);
  if (anyCorrect(root)) return;

  let cur: TsumegoNode | undefined = root;
  while (cur) {
    if (!cur.isWrong) cur.isCorrect = true;
    if (cur.children.length === 0) {
      if (!cur.isWrong) cur.isTerminalSuccess = true;
      break;
    }
    cur = cur.children[0];
  }
}

function findFirstHint(node: TsumegoNode, size: BoardSize): string | undefined {
  const first = node.children.find((c) => c.isCorrect && c.move?.point);
  if (!first?.move?.point) return undefined;
  const cols = 'ABCDEFGHJKLMNOPQRST';
  return `${cols[first.move.point.x] ?? ''}${size.h - first.move.point.y}`;
}

function computeViewport(points: Point[], size: BoardSize): TsumegoViewport {
  if (points.length === 0) return { minX: 0, maxX: size.w - 1, minY: 0, maxY: size.h - 1 };
  let minX = size.w - 1, maxX = 0, minY = size.h - 1, maxY = 0;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX: Math.max(0, minX - 2),
    maxX: Math.min(size.w - 1, maxX + 2),
    minY: Math.max(0, minY - 2),
    maxY: Math.min(size.h - 1, maxY + 2),
  };
}

export interface ParseProblemMeta {
  idPrefix?: string;
  collectionId: string;
  category?: TsumegoCategory;
  defaultRank?: RankNumber;
}

/**
 * 解析单道或批量 MakaGO / 经典死活 SGF 集合（支持一个文件内含多道题）。
 */
export function parseTsumegoSgfCollection(sgfText: string, meta: ParseProblemMeta): TsumegoProblem[] {
  const roots = parseSgfCollection(sgfText);
  return roots.map((raw, idx) => {
    const size = parseSize(raw.props.SZ?.[0]);
    const setupB = expandPointList(raw.props.AB ?? [], size);
    const setupW = expandPointList(raw.props.AW ?? [], size);
    const allPoints: Point[] = [...setupB, ...setupW];

    const root = buildTree(raw, size, { n: 0 }, allPoints);
    ensureFallbackMainline(root);

    const firstChildColor = root.children[0]?.move?.color;
    const plRaw = raw.props.PL?.[0]?.toUpperCase();
    const toPlay: Color = plRaw === 'W' ? 'W' : plRaw === 'B' ? 'B' : (firstChildColor ?? 'B');

    const rankRaw = raw.props.RK?.[0] ?? raw.props.BR?.[0] ?? raw.props.GN?.[0];
    const rank = parseRankLabel(rankRaw, meta.defaultRank ?? -10);
    const title = (raw.props.GN?.[0] ?? raw.props.EV?.[0] ?? `死活题 #${idx + 1}`).trim();
    const firstMove = root.children.find((c) => c.isCorrect)?.move?.point;
    const cols = 'ABCDEFGHJKLMNOPQRST';
    const hint = firstMove ? `${cols[firstMove.x] ?? '?'}${size.h - firstMove.y}` : findFirstHint(root, size);

    return {
      id: `${meta.idPrefix ?? meta.collectionId}-${idx + 1}`,
      collectionId: meta.collectionId,
      title,
      rank,
      rankLabel: formatRank(rank),
      category: meta.category ?? 'life_death',
      boardSize: size,
      toPlay,
      setup: { B: setupB, W: setupW },
      viewport: computeViewport(allPoints, size),
      root,
      hint,
    };
  });
}

export interface MakaGoManifestJson {
  version?: string;
  totalProblems?: number;
  collections: Array<{
    id: string;
    name: string;
    description?: string;
    category?: TsumegoCategory;
    minRank?: string;
    maxRank?: string;
    count: number;
    shardPath?: string;
  }>;
}

/**
 * 解析 MakaGO 2.6 万题库分片索引 manifest（collections.json），实现按题集与级别按需加载。
 */
export function parseMakaGoManifest(jsonText: string): TsumegoCollectionMeta[] {
  const parsed = JSON.parse(jsonText) as MakaGoManifestJson;
  if (!parsed || !Array.isArray(parsed.collections)) {
    throw new Error('无效的 MakaGO 题库索引格式：缺少 collections 数组');
  }
  return parsed.collections.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description ?? '',
    category: c.category ?? 'life_death',
    rankRange: [parseRankLabel(c.minRank, -20), parseRankLabel(c.maxRank, 5)],
    totalCount: Math.max(0, Number(c.count) || 0),
    sourceFormat: 'makago-sgf',
    shardPath: c.shardPath,
  }));
}
