import type { Color, Evaluation, Game, GameNode, MovePoint, PositionSpec } from '@gosoul/core';
import { evaluateGame } from './pipeline';
import type { EvaluationPipelineInput, EvaluationReport, MoveAnalysisInput } from './types';

/** 与 @gosoul/engine 解耦的最小分析引擎接口，便于宿主接入与单测 */
export interface SupplementalAnalyzeOptions {
  maxVisits?: number;
  topN?: number;
  allowMoves?: Array<{ player: Color; moves: MovePoint[]; untilDepth?: number }>;
  signal?: AbortSignal;
}

export interface SupplementalAnalysisEngine {
  analyze(spec: PositionSpec, opts?: SupplementalAnalyzeOptions): Promise<Evaluation>;
}

/**
 * 从宿主 Game 与 evalCache 构建严格同根的测评输入：
 * - node[i]（第 i 手）对应的根局面是 node[i-1] 的评估（落子前）。
 * - 若提供了 supplementalMap（来自同根 allowMoves 补算），按节点 ID 注入 supplementalEval 并标记 sameRootVerified = true。
 */
export function buildMoveInputsFromGame(
  game: Game,
  supplementalMap?: ReadonlyMap<string, Evaluation>,
  targetNode?: GameNode,
): MoveAnalysisInput[] {
  const line = game.lineThrough(targetNode);
  const inputs: MoveAnalysisInput[] = [];

  for (let i = 1; i < line.length; i++) {
    const prevNode = line[i - 1]!;
    const currNode = line[i]!;
    if (!currNode.move) continue;

    const rootEval = game.evalCache.get(prevNode.id);
    const supplementalEval = supplementalMap?.get(currNode.id);

    inputs.push({
      nodeId: currNode.id,
      turn: i,
      move: currNode.move,
      rootEval,
      supplementalEval,
      sameRootVerified: supplementalEval ? true : undefined,
    });
  }

  return inputs;
}

export interface EvaluateGameWithHostOptions {
  game: Game;
  gameId: string;
  configHash: string;
  targetNode?: GameNode;
  /** 若提供引擎实例，将对未进入根局面 Top-N 候选的实战手自动发起同根 allowMoves 定向补算 */
  engine?: SupplementalAnalysisEngine;
  supplementalVisits?: number;
  signal?: AbortSignal;
  pipelineOptions?: EvaluationPipelineInput['options'];
  phases?: EvaluationPipelineInput['phases'];
}

/**
 * 宿主适配器：连接 Game.evalCache + allowMoves 定向补算 + evaluateGame，
 * 输出单一权威 EvaluationReport 供 Claude 复盘 UI 只读消费。
 */
export async function evaluateGameWithHost(opts: EvaluateGameWithHostOptions): Promise<EvaluationReport> {
  const { game, gameId, configHash, targetNode, engine, supplementalVisits = 200, signal, pipelineOptions, phases } = opts;
  const startRevision = game.analysisRevision;
  const supplementalMap = new Map<string, Evaluation>();

  const buildInput = (): EvaluationPipelineInput => ({
    gameId,
    boardSize: game.info.size,
    rules: game.info.rules,
    komi: game.info.komi,
    configHash,
    moves: buildMoveInputsFromGame(game, supplementalMap, targetNode),
    phases,
    options: pipelineOptions,
  });

  let report = evaluateGame(buildInput());

  // 对缺实战手候选的节点，在同一根局面（prevNode）上用 allowMoves 定向补算
  if (engine && report.provenance.movesNeedingAllowMoves.length > 0 && !signal?.aborted) {
    const line = game.lineThrough(targetNode);
    for (const turn of report.provenance.movesNeedingAllowMoves) {
      if (signal?.aborted || game.analysisRevision !== startRevision) break;
      const prevNode = line[turn - 1];
      const currNode = line[turn];
      if (!prevNode || !currNode?.move) continue;
      if (!game.evalCache.get(prevNode.id)) continue; // 根局面本身未分析时不补算

      const rootSpec = game.exportPosition(prevNode);
      const supEval = await engine.analyze(rootSpec, {
        maxVisits: supplementalVisits,
        topN: 1,
        allowMoves: [{ player: currNode.move.color, moves: [currNode.move.point], untilDepth: 1 }],
        signal,
      });

      if (game.analysisRevision !== startRevision) break;
      supplementalMap.set(currNode.id, supEval);
    }

    if (supplementalMap.size > 0 && game.analysisRevision === startRevision) {
      report = evaluateGame(buildInput());
    }
  }

  return report;
}

/**
 * 给 Claude 复盘 UI 消费的只读视图摘要（UI 禁止复制算法，只渲染本报告）。
 */
export interface ReviewUiReportPayload {
  report: EvaluationReport;
  strengthDisplay: {
    black: { rankRange: string; badge: '实验/未校准' | '已校准'; basisNote: string };
    white: { rankRange: string; badge: '实验/未校准' | '已校准'; basisNote: string };
  };
}

export function buildReviewReportPayload(report: EvaluationReport): ReviewUiReportPayload {
  return {
    report,
    strengthDisplay: {
      black: {
        rankRange: report.strength.black.rankRange,
        badge: report.strength.black.experimentalLabel,
        basisNote: report.strength.black.basisNote,
      },
      white: {
        rankRange: report.strength.white.rankRange,
        badge: report.strength.white.experimentalLabel,
        basisNote: report.strength.white.basisNote,
      },
    },
  };
}
