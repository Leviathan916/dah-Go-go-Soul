import {
  pointToGtp,
  type Evaluation,
  type Game,
  type GameNode,
} from '@gosoul/core';
import { describeMoveContext } from './board-context';
import type {
  AnalysisEvidence,
  CandidateEvidence,
  EvaluationSnapshot,
} from './types';

/**
 * 最小补算接口：只暴露 commentary 需要的 analyze，不 import engine 运行时。
 * 传 KataGoEngine 可直接满足；测试可传 fake。
 */
export interface EvidenceEngine {
  analyze(spec: ReturnType<Game['exportPosition']>, opts?: {
    maxVisits?: number;
    topN?: number;
    includeOwnership?: boolean;
    analysisPVLen?: number;
  }): Promise<Evaluation>;
}

export interface ExtractEvidenceOptions {
  game: Game;
  nodeId?: string;
  docEpoch?: number;
  stamp?: { bootId: string; docEpoch: number; rev: number };
  minVisits?: number;
  /** 用于缺 before/after 或需要 ownership 时的按需补算；不传则只读缓存 */
  engine?: EvidenceEngine;
  maxVisits?: number;
  topN?: number;
  /** 仅当显式 true 时补算；默认 false，避免单次讲解触发大搜索 */
  fillMissing?: boolean;
  /** 要求 before/after 带 ownership；缺失时仅在 fillMissing 下补算 */
  requireOwnership?: boolean;
}

export class EvidenceExtractionError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'EvidenceExtractionError';
    this.code = code;
  }
}

const toSnapshot = (ev: Evaluation): EvaluationSnapshot => ({
  winrateBlack: ev.winrate,
  scoreLeadBlack: ev.scoreLead,
  visits: ev.visits,
  rules: ev.metadata.rules,
  komi: ev.metadata.komi,
  ...(ev.metadata.engineVersion ? { engineVersion: ev.metadata.engineVersion } : {}),
  ...(ev.metadata.modelId ? { modelId: ev.metadata.modelId } : {}),
  candidates: ev.candidates.map((c) => ({
    gtp: c.gtp,
    winrateBlack: c.winrate,
    scoreLeadBlack: c.scoreLead,
    visits: c.visits,
    pv: c.pv.map((p) => pointToGtp(p, ev.size)),
  })),
  ...(ev.ownership ? { ownership: [...ev.ownership] } : {}),
});

const meanOwnership = (arr: number[] | undefined): number | undefined => {
  if (!arr || arr.length === 0) return undefined;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
};

const localShift = (
  before: Evaluation | undefined,
  after: Evaluation | undefined,
  node: GameNode,
  size: { w: number; h: number },
): number | undefined => {
  if (!before?.ownership || !after?.ownership || !node.move?.point) return undefined;
  const { x: cx, y: cy } = node.move.point;
  let b = 0, a = 0, n = 0;
  for (let y = Math.max(0, cy - 4); y <= Math.min(size.h - 1, cy + 4); y++) {
    for (let x = Math.max(0, cx - 4); x <= Math.min(size.w - 1, cx + 4); x++) {
      const i = y * size.w + x;
      b += before.ownership[i] ?? 0;
      a += after.ownership[i] ?? 0;
      n++;
    }
  }
  return n ? a / n - b / n : undefined;
};

/**
 * 从 Game.lineThrough + evalCache 提取单手证据。
 * 不主动全盘扫描；fillMissing=true 且提供 engine 时才补 before/after。
 */
export async function extractAnalysisEvidence(options: ExtractEvidenceOptions): Promise<AnalysisEvidence> {
  const { game, nodeId, docEpoch, engine, fillMissing = false } = options;
  const target = nodeId ? game.getNode(nodeId) : game.current;
  if (!target) throw new EvidenceExtractionError('NODE_NOT_FOUND', `节点 ${nodeId ?? '(current)'} 不存在`);
  if (target.untrustedReason) {
    throw new EvidenceExtractionError('UNTRUSTED_NODE', `节点 ${target.id} 所在分支不可信：${target.untrustedReason}`);
  }

  const line = game.lineThrough(target);
  const moveNumber = game.moveNumberOf(target);
  const afterNode = line[moveNumber];
  const beforeNode = line[moveNumber - 1];
  if (!afterNode?.move || !beforeNode) {
    throw new EvidenceExtractionError('NO_ACTUAL_MOVE', '该节点没有可讲解的实际着法（开局/非法节点）');
  }

  let before = game.evalCache.get(beforeNode.id);
  let after = game.evalCache.get(afterNode.id);
  const minVisits = options.minVisits ?? 10;
  const needsBefore = !before || (options.requireOwnership === true && !before.ownership);
  const needsAfter = !after || (options.requireOwnership === true && !after.ownership);

  if (fillMissing && engine) {
    const fill = async (node: GameNode): Promise<Evaluation> => {
      const startRevision = game.analysisRevision;
      const ev = await engine.analyze(game.exportPosition(node), {
        maxVisits: options.maxVisits ?? 200,
        topN: options.topN ?? 5,
        includeOwnership: true,
        analysisPVLen: 8,
      });
      if (game.analysisRevision !== startRevision || !game.getNode(node.id)) {
        throw new EvidenceExtractionError('STALE_REVISION', '补算期间棋局分析版本已变化，拒绝采信旧结果');
      }
      game.evalCache.setIf(node.id, ev, () => game.analysisRevision === startRevision);
      return ev;
    };
    if (needsBefore) before = await fill(beforeNode);
    if (needsAfter) after = await fill(afterNode);
  }

  const limitations: string[] = [];
  if (!before) limitations.push('缺少落子前评估（before），无法计算同根候选损失。');
  if (!after) limitations.push('缺少落子后评估（after），无法给出局面变化。');
  if (before && before.visits < minVisits) limitations.push(`落子前访问数 ${before.visits} 低于 ${minVisits}。`);
  if (after && after.visits < minVisits) limitations.push(`落子后访问数 ${after.visits} 低于 ${minVisits}。`);
  if (!before?.ownership || !after?.ownership) limitations.push('未含双方 ownership；不能做领地/厚薄推断。');
  if (before && !before.candidates.some((c) => c.gtp === pointToGtp(afterNode.move!.point, game.info.size))) {
    limitations.push('实战着法未进入落子前根局面候选；候选对比与推荐可能不完整。');
  }

  const candidates: CandidateEvidence[] = before
    ? before.candidates.map((c) => ({
        gtp: c.gtp,
        winrateBlack: c.winrate,
        scoreLeadBlack: c.scoreLead,
        visits: c.visits,
        pv: c.pv.map((p) => pointToGtp(p, before!.size)),
      }))
    : [];

  const actualMoveGtp = pointToGtp(afterNode.move.point, game.info.size);
  const recommendedMoveGtp = candidates[0]?.gtp ?? null;
  const boardContext = describeMoveContext(game, beforeNode, afterNode.move.point, recommendedMoveGtp, afterNode.move.color);
  const globalBefore = meanOwnership(before?.ownership);
  const globalAfter = meanOwnership(after?.ownership);
  const local = localShift(before, after, afterNode, game.info.size);
  const ownershipSummary =
    local !== undefined && globalBefore !== undefined && globalAfter !== undefined
      ? { localShift: local, globalBalance: globalAfter - globalBefore }
      : undefined;

  return {
    schemaVersion: 1,
    gameId: game.info.extra?.GN?.[0] || game.info.name || 'local',
    nodeId: afterNode.id,
    boardSize: { ...game.info.size },
    gameRevision: game.version,
    analysisRevision: game.analysisRevision,
    ...(docEpoch !== undefined ? { docEpoch } : {}),
    ...(options.stamp ? { stamp: options.stamp } : {}),
    moveNumber,
    player: afterNode.move.color,
    actualMoveGtp,
    recommendedMoveGtp,
    ...(before ? { before: toSnapshot(before) } : {}),
    ...(after ? { after: toSnapshot(after) } : {}),
    candidates,
    boardContext,
    ...(ownershipSummary ? { ownershipSummary } : {}),
    limitations,
  };
}
