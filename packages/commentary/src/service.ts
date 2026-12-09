import type { Game } from '@gosoul/core';
import type { AnalysisEvidence, CommentaryTask, EvidenceValidationResult } from './types';
import { extractAnalysisEvidence, type EvidenceEngine } from './extractor';
import { classifyMoveIssue, type CommentaryPhase } from './classifier';
import { analyzeStrategicContext } from './strategic';
import { buildCommentaryTask } from './generator';
import { validateTask, type EvidenceExpectation } from './validator';

export interface BuildTaskOptions {
  nodeId?: string;
  docEpoch?: number;
  minVisits?: number;
  maxVisits?: number;
  topN?: number;
  fillMissing?: boolean;
  phase?: CommentaryPhase;
  requireOwnership?: boolean;
  scoreLoss?: number;
  winrateLoss?: number;
  reliable?: boolean;
  /** 报告已判定的六档 */
  tier?: import('@gosoul/evaluator').MoveQualityTier;
}

export interface BuiltCommentaryTask {
  task: CommentaryTask;
  evidence: AnalysisEvidence;
  validation: EvidenceValidationResult;
}

/**
 * Phase 2 的确定性编排：不做 LLM 调用，不修改 Game。
 * Phase 3 的 suite CommentaryService 可以复用这里的 buildTask。
 */
export class CommentaryEngine {
  constructor(
    private readonly game: Game,
    private readonly engine?: EvidenceEngine,
  ) {}

  async buildTask(options: BuildTaskOptions = {}): Promise<BuiltCommentaryTask> {
    const nodeId = options.nodeId ?? this.game.current.id;
    const evidence = await extractAnalysisEvidence({
      game: this.game,
      nodeId,
      ...(options.docEpoch !== undefined ? { docEpoch: options.docEpoch } : {}),
      ...(options.minVisits !== undefined ? { minVisits: options.minVisits } : {}),
      ...(this.engine ? { engine: this.engine } : {}),
      ...(options.fillMissing !== undefined ? { fillMissing: options.fillMissing } : {}),
      ...(options.maxVisits !== undefined ? { maxVisits: options.maxVisits } : {}),
      ...(options.topN !== undefined ? { topN: options.topN } : {}),
      ...(options.requireOwnership !== undefined ? { requireOwnership: options.requireOwnership } : {}),
    });
    const target = this.game.getNode(nodeId)!;
    const moveNumber = this.game.moveNumberOf(target);
    const player = target.move?.color ?? 'B';
    const expectation: EvidenceExpectation = {
      gameId: evidence.gameId,
      nodeId: evidence.nodeId,
      moveNumber,
      player,
      boardSize: this.game.info.size,
      analysisRevision: this.game.analysisRevision,
      ...(options.docEpoch !== undefined ? { docEpoch: options.docEpoch } : {}),
      minVisits: options.minVisits ?? 10,
      evalCache: this.game.evalCache,
    };
    const issue = classifyMoveIssue({
      evidence,
      ...(options.phase ? { phase: options.phase } : {}),
      ...(options.scoreLoss !== undefined ? { scoreLoss: options.scoreLoss } : {}),
      ...(options.winrateLoss !== undefined ? { winrateLoss: options.winrateLoss } : {}),
      ...(options.reliable !== undefined ? { reliable: options.reliable } : {}),
      ...(options.tier !== undefined ? { tier: options.tier } : {}),
    });
    const strategic = analyzeStrategicContext(evidence);
    const task = buildCommentaryTask(evidence, issue, strategic);
    return { task, evidence, validation: validateTask(task, expectation) };
  }
}
