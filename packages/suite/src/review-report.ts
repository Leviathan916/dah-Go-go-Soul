import type { Game } from '@gosoul/core';
import { isCancelled } from '@gosoul/engine';
import {
  buildReviewReportPayload,
  evaluateGameWithHost,
  type EvaluationReport,
  type ReviewUiReportPayload,
  type SupplementalAnalysisEngine,
  type StrengthCalibrationProfile,
} from '@gosoul/evaluator';
import type { SnapshotStamp } from './rpc/protocol';

export type ReviewReportErrorCode = 'REVIEW_BUSY' | 'STALE_REVISION' | 'CANCELLED' | 'NOT_FOUND';

export class ReviewReportError extends Error {
  constructor(
    public readonly code: ReviewReportErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ReviewReportError';
  }
}

export interface ReviewReportServiceOptions {
  game: Game;
  engine?: SupplementalAnalysisEngine;
  configHash: string;
  gameId?: string;
  maxVisits?: number;
  getStamp?: () => SnapshotStamp;
  calibrationProfile?: StrengthCalibrationProfile;
}

export interface ReviewReportBuildOptions {
  requestId?: string;
  targetNodeId?: string;
  maxVisits?: number;
  signal?: AbortSignal;
  onProgress?: (p: { phase: 'analysis' | 'supplement' | 'done'; done: number; total: number }) => void;
}

export interface ReviewReportBuildResult {
  analysisKey: string;
  report: EvaluationReport;
  payload: ReviewUiReportPayload;
  analysisRevision: number;
  stamp: SnapshotStamp;
}

/**
 * 宿主侧评估报告服务：
 * - 只调用 evaluateGameWithHost，绝不重算 evaluator 指标；
 * - 同一时刻只允许一个报告任务，重复请求抛 REVIEW_BUSY；
 * - 严格锁定 analysisRevision 与 docEpoch，期间变更抛 STALE_REVISION；
 * - 不修改 evalCache 以外的全局状态。
 */
export class ReviewReportService {
  private readonly game: Game;
  private readonly engine?: SupplementalAnalysisEngine;
  private readonly configHash: string;
  private readonly gameId: string;
  private readonly maxVisits: number;
  private readonly getStamp?: () => SnapshotStamp;
  private readonly calibrationProfile?: StrengthCalibrationProfile;

  private activeController: AbortController | null = null;
  private activeRequestId: string | null = null;

  constructor(options: ReviewReportServiceOptions) {
    this.game = options.game;
    this.engine = options.engine;
    this.configHash = options.configHash;
    this.gameId = options.gameId ?? 'default';
    this.maxVisits = options.maxVisits ?? 200;
    this.getStamp = options.getStamp;
    this.calibrationProfile = options.calibrationProfile;
  }

  get isBusy(): boolean {
    return this.activeController !== null;
  }

  cancel(targetRequestId?: string): boolean {
    if (!this.activeController) return false;
    if (targetRequestId && this.activeRequestId !== targetRequestId) return false;
    if (this.activeController.signal.aborted) return false;
    this.activeController.abort();
    return true;
  }

  async build(opts: ReviewReportBuildOptions = {}): Promise<ReviewReportBuildResult> {
    if (this.activeController) {
      throw new ReviewReportError('REVIEW_BUSY', '已有复盘报告任务正在进行');
    }

    const targetNode = opts.targetNodeId !== undefined
      ? this.game.getNode(opts.targetNodeId)
      : this.game.current;
    if (!targetNode) {
      throw new ReviewReportError('NOT_FOUND', `节点 ${opts.targetNodeId} 不存在`);
    }

    if (opts.signal?.aborted) {
      throw new ReviewReportError('CANCELLED', '复盘报告已取消');
    }

    const controller = new AbortController();
    this.activeController = controller;
    this.activeRequestId = opts.requestId ?? null;

    const onExternalAbort = () => controller.abort();
    opts.signal?.addEventListener('abort', onExternalAbort, { once: true });

    const startRevision = this.game.analysisRevision;
    const evidence = () => JSON.stringify([this.game.analysisRevision,
      this.game.lineThrough(targetNode).map(n => [n.id, this.game.evalCache.has(n.id) ? this.game.evalCache.revisionOf(n.id) : 0])]);
    const analysisKey = evidence();
    const startStamp: SnapshotStamp = this.getStamp?.() ?? {
      bootId: 'local',
      docEpoch: 0,
      rev: this.game.version,
    };

    try {
      opts.onProgress?.({ phase: 'analysis', done: 0, total: 1 });

      // 若外部提供引擎，包装一层以在触发 allowMoves 补算时上报 supplement 进度
      let reportedSupplement = false;
      const wrappedEngine: SupplementalAnalysisEngine | undefined = this.engine
        ? {
            analyze: async (spec, analyzeOpts) => {
              if (!reportedSupplement) {
                reportedSupplement = true;
                opts.onProgress?.({ phase: 'supplement', done: 0, total: 1 });
              }
              return this.engine!.analyze(spec, analyzeOpts);
            },
          }
        : undefined;

      const report = await evaluateGameWithHost({
        game: this.game,
        gameId: this.gameId,
        configHash: this.configHash,
        targetNode,
        engine: wrappedEngine,
        supplementalVisits: opts.maxVisits ?? this.maxVisits,
        signal: controller.signal,
        ...(this.calibrationProfile ? { pipelineOptions: { calibrationProfile: this.calibrationProfile } } : {}),
      });

      if (controller.signal.aborted) {
        throw new ReviewReportError('CANCELLED', '复盘报告已取消');
      }

      const currentStamp = this.getStamp?.();
      if (
        this.game.analysisRevision !== startRevision || evidence() !== analysisKey ||
        (currentStamp && currentStamp.docEpoch !== startStamp.docEpoch)
      ) {
        throw new ReviewReportError('STALE_REVISION', '生成报告期间棋局配置或棋谱已变更，旧报告已丢弃');
      }

      const payload = buildReviewReportPayload(report);
      opts.onProgress?.({ phase: 'done', done: 1, total: 1 });

      return {
        report,
        payload,
        analysisKey, analysisRevision: startRevision,
        stamp: startStamp,
      };
    } catch (error) {
      if (error instanceof ReviewReportError) throw error;
      if (controller.signal.aborted || isCancelled(error)) {
        throw new ReviewReportError('CANCELLED', '复盘报告已取消');
      }
      throw error;
    } finally {
      opts.signal?.removeEventListener('abort', onExternalAbort);
      if (this.activeController === controller) {
        this.activeController = null;
        this.activeRequestId = null;
      }
    }
  }
}
