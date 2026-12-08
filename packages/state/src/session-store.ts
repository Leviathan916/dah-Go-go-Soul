import type { Evaluation, GameSnapshot } from '@gosoul/core';
import { CONTRACT_VERSION, type EngineStatus, type SyncEnvelope } from '@gosoul/contracts';
import type { EvaluationReport } from '@gosoul/evaluator';
import { computePositionHash, RequestLockManager } from './request-lock';
import type {
  AcceptResultOutcome,
  ActiveRequestLock,
  AnalysisStatus,
  ApplicationState,
  GameSession,
  RequestLockInput,
  RpcSyncPayloadLike,
} from './types';

function deriveBranchId(snapshot: GameSnapshot): string {
  // 当前节点所在路径上的最近分支特征：沿 path 拼接末尾节点 ID 作为分支标识
  return snapshot.currentId;
}

export class GameSessionStore {
  private state: ApplicationState;
  private readonly lock = new RequestLockManager();
  private readonly listeners = new Set<() => void>();

  constructor(initialUi?: Partial<ApplicationState['ui']>) {
    this.state = {
      game: { session: null, snapshot: null },
      analysis: { activeRequestKey: null, activeRequestId: null, evaluation: null, stale: false },
      evaluation: { report: null, reportConfigHash: null, stale: false },
      ui: {
        layoutMode: initialUi?.layoutMode ?? 'auto',
        theme: initialUi?.theme ?? 'dark',
        activePanel: initialUi?.activePanel ?? 'review',
      },
      engine: null,
    };
  }

  getState(): ApplicationState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private notify(): void {
    for (const fn of [...this.listeners]) fn();
  }

  /**
   * 兼容现有 RPC `sync` 返回的 SyncEnvelope，初始化或重连恢复单一权威会话。
   */
  hydrateFromSync(envelope: SyncEnvelope | RpcSyncPayloadLike, gameId = 'default'): void {
    const isLegacy = 'board' in envelope && !!envelope.board;
    const snapshot = isLegacy ? (envelope as SyncEnvelope).board : (envelope as RpcSyncPayloadLike).snapshot;
    const analysisRevision = isLegacy
      ? (envelope as SyncEnvelope).analysisRevision
      : ((envelope as RpcSyncPayloadLike).analysisRevision ?? 0);
    const info = isLegacy ? (envelope as SyncEnvelope).record.info : snapshot.info;
    const sourceInfo = isLegacy ? (envelope as SyncEnvelope).record.sourceInfo : ((envelope as RpcSyncPayloadLike).sourceInfo ?? snapshot.info);
    const sgf = isLegacy ? (envelope as SyncEnvelope).record.sgf : ((envelope as RpcSyncPayloadLike).sgf ?? '');
    const rootNodeId = snapshot.path[0] ?? snapshot.currentId;
    const rawEngine = isLegacy ? (envelope as SyncEnvelope).engine : (envelope as RpcSyncPayloadLike).engine;
    const engine: EngineStatus | null = rawEngine
      ? {
          schemaVersion: CONTRACT_VERSION,
          state: rawEngine.state,
          queue: rawEngine.queue,
          ...(rawEngine.pid !== undefined ? { pid: rawEngine.pid } : {}),
          ...(rawEngine.error !== undefined ? { error: rawEngine.error } : {}),
          ...(rawEngine.model !== undefined ? { model: rawEngine.model } : {}),
          ...(rawEngine.backend !== undefined ? { backend: rawEngine.backend } : {}),
          ...(rawEngine.version !== undefined ? { version: rawEngine.version } : {}),
          ...(rawEngine.recentLogs !== undefined ? { recentLogs: rawEngine.recentLogs } : {}),
        }
      : null;

    const session: GameSession = {
      gameId,
      boardSize: snapshot.size,
      rules: {
        ruleset: info.rules,
        komi: info.komi,
        handicap: info.handicap,
      },
      currentMove: snapshot.moveNumber,
      currentBranchId: deriveBranchId(snapshot),
      currentPositionHash: computePositionHash(snapshot),
      analysisRevision,
      record: { info, sourceInfo, sgf, rootNodeId },
      analysisStatus: 'idle',
    };

    this.lock.invalidate();
    this.state = {
      ...this.state,
      game: { session, snapshot },
      analysis: {
        activeRequestKey: null,
        activeRequestId: null,
        evaluation: snapshot.evaluation ?? null,
        stale: false,
      },
      evaluation: { report: null, reportConfigHash: null, stale: false },
      engine,
    };
    this.notify();
  }

  /**
   * 兼容现有 RPC `snapshot` 事件；若位置、分支或规则版本发生变化，立即失效旧分析锁并标记过期。
   */
  applySnapshot(snapshot: GameSnapshot, analysisRevision?: number, gameId?: string): void {
    const prev = this.state.game.session;
    const nextGameId = gameId ?? prev?.gameId ?? 'default';
    const nextRev = analysisRevision ?? prev?.analysisRevision ?? 0;
    const nextPosHash = computePositionHash(snapshot);
    const nextBranch = deriveBranchId(snapshot);

    const positionChanged = !prev || prev.gameId !== nextGameId || prev.currentPositionHash !== nextPosHash;
    const revisionChanged = !prev || prev.analysisRevision !== nextRev;

    const nextSession: GameSession = {
      gameId: nextGameId,
      boardSize: snapshot.size,
      rules: {
        ruleset: snapshot.info.rules,
        komi: snapshot.info.komi,
        handicap: snapshot.info.handicap,
      },
      currentMove: snapshot.moveNumber,
      currentBranchId: nextBranch,
      currentPositionHash: nextPosHash,
      analysisRevision: nextRev,
      record: {
        info: snapshot.info,
        sourceInfo: prev?.record.sourceInfo ?? snapshot.info,
        sgf: prev?.record.sgf ?? '',
        rootNodeId: snapshot.path[0] ?? snapshot.currentId,
      },
      analysisStatus: positionChanged || revisionChanged ? 'idle' : (prev?.analysisStatus ?? 'idle'),
      selectedCandidate: positionChanged ? undefined : prev?.selectedCandidate,
    };

    if (positionChanged || revisionChanged) {
      this.lock.invalidate();
    }

    this.state = {
      ...this.state,
      game: { session: nextSession, snapshot },
      analysis: positionChanged || revisionChanged
        ? {
            activeRequestKey: null,
            activeRequestId: null,
            evaluation: snapshot.evaluation ?? null,
            // 规则/贴目/树结构 revision 变化时，缓存里的旧评估一律标 stale；
            // 仅位置变化且该节点本来就有缓存评估时，才允许不标 stale。
            stale: revisionChanged || (positionChanged && !snapshot.evaluation),
          }
        : this.state.analysis,
      evaluation: revisionChanged
        ? { ...this.state.evaluation, stale: this.state.evaluation.report !== null }
        : this.state.evaluation,
    };
    this.notify();
  }

  beginAnalysisRequest(
    params: Omit<RequestLockInput, 'gameId' | 'positionHash' | 'analysisRevision'>,
    status: AnalysisStatus = 'running',
  ): ActiveRequestLock {
    const session = this.state.game.session;
    if (!session) {
      throw new Error('Cannot begin analysis request without an active GameSession');
    }
    const lock = this.lock.beginRequest({
      ...params,
      gameId: session.gameId,
      positionHash: session.currentPositionHash,
      analysisRevision: session.analysisRevision,
    });
    this.state = {
      ...this.state,
      game: {
        ...this.state.game,
        session: { ...session, analysisStatus: status },
      },
      analysis: {
        ...this.state.analysis,
        activeRequestKey: lock.requestKey,
        activeRequestId: lock.analysisRequestId,
        error: undefined,
      },
    };
    this.notify();
    return lock;
  }

  applyAnalysisResult(requestKey: string, evaluation: Evaluation): AcceptResultOutcome {
    const session = this.state.game.session;
    const outcome = this.lock.acceptResult(requestKey, session);
    if (!outcome.accepted) return outcome;

    const nextStatus: AnalysisStatus = evaluation.isFinal ? 'completed' : 'running';
    this.state = {
      ...this.state,
      game: {
        ...this.state.game,
        session: session ? { ...session, analysisStatus: nextStatus } : null,
      },
      analysis: {
        ...this.state.analysis,
        evaluation,
        stale: false,
        error: undefined,
      },
    };
    this.notify();
    return outcome;
  }

  applyEvaluationReport(report: EvaluationReport, expectedConfigHash?: string): boolean {
    const session = this.state.game.session;
    if (!session || report.gameId !== session.gameId) return false;
    if (expectedConfigHash && report.configHash !== expectedConfigHash) return false;
    if (report.komi !== session.rules.komi || report.rules !== session.rules.ruleset) return false;

    this.state = {
      ...this.state,
      evaluation: {
        report,
        reportConfigHash: report.configHash,
        stale: false,
      },
    };
    this.notify();
    return true;
  }

  setEngineStatus(status: EngineStatus): void {
    const disconnected = status.state === 'stopped' || status.state === 'failed';
    const session = this.state.game.session;
    if (disconnected) {
      this.lock.invalidate();
    }
    this.state = {
      ...this.state,
      engine: status,
      game: session && disconnected
        ? { ...this.state.game, session: { ...session, analysisStatus: status.state === 'failed' ? 'failed' : 'idle' } }
        : this.state.game,
      analysis: disconnected
        ? {
            ...this.state.analysis,
            activeRequestKey: null,
            activeRequestId: null,
            stale: this.state.analysis.evaluation !== null,
            error: status.error,
          }
        : this.state.analysis,
    };
    this.notify();
  }

  setUiPreferences(patch: Partial<ApplicationState['ui']>): void {
    this.state = {
      ...this.state,
      ui: { ...this.state.ui, ...patch },
    };
    this.notify();
  }

  selectCandidate(gtp?: string): void {
    const session = this.state.game.session;
    if (!session) return;
    this.state = {
      ...this.state,
      game: {
        ...this.state.game,
        session: { ...session, selectedCandidate: gtp },
      },
    };
    this.notify();
  }
}
