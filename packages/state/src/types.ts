import type { BoardSize, Evaluation, GameInfo, GameSnapshot } from '@gosoul/core';
import type { EngineStatus, GameRecord } from '@gosoul/contracts';
import type { EngineState } from '@gosoul/engine';
import type { EvaluationReport } from '@gosoul/evaluator';

export type AnalysisStatus = 'idle' | 'queued' | 'running' | 'completed' | 'failed';

export interface GameSession {
  gameId: string;
  boardSize: BoardSize;
  rules: {
    ruleset: string;
    komi: number;
    handicap: number;
  };
  currentMove: number;
  currentBranchId: string;
  currentPositionHash: string;
  analysisRevision: number;
  record: Pick<GameRecord, 'info' | 'sourceInfo' | 'sgf'> & { rootNodeId: string };
  analysisStatus: AnalysisStatus;
  selectedCandidate?: string;
}

  /** 兼容旧 RPC `sync` 返回的 SyncPayload（snapshot/sgf/sourceInfo/engine） */
export interface RpcSyncPayloadLike {
  snapshot: GameSnapshot;
  sgf?: string;
  sourceInfo?: GameInfo;
  analysisRevision?: number;
  engine?: {
    state: EngineState;
    pid?: number;
    error?: string;
    queue: { pending: number; inFlight: number; delayed: number };
    model?: string;
    backend?: string;
    version?: string;
    recentLogs?: Array<{ ts: number; level: 'info' | 'warn' | 'error'; text: string }>;
  };
}

export interface RequestLockInput {
  gameId: string;
  positionHash: string;
  analysisRequestId: string;
  engineVersion: string;
  modelId: string;
  configHash: string;
  analysisRevision: number;
}

export interface ActiveRequestLock extends RequestLockInput {
  requestKey: string;
}

export interface ApplicationState {
  game: {
    session: GameSession | null;
    snapshot: GameSnapshot | null;
  };
  analysis: {
    activeRequestKey: string | null;
    activeRequestId: string | null;
    evaluation: Evaluation | null;
    stale: boolean;
    error?: string;
  };
  evaluation: {
    report: EvaluationReport | null;
    reportConfigHash: string | null;
    stale: boolean;
  };
  ui: {
    layoutMode: 'auto' | 'mobile' | 'desktop';
    theme: 'dark' | 'light' | 'system';
    activePanel: string;
  };
  engine: EngineStatus | null;
}

export type AcceptResultOutcome =
  | { accepted: true }
  | {
      accepted: false;
      reason:
        | 'no-session'
        | 'no-active-request'
        | 'request-key-mismatch'
        | 'game-mismatch'
        | 'position-mismatch'
        | 'revision-mismatch';
    };

export function createInitialGameInfo(): GameInfo {
  return {
    size: { w: 19, h: 19 },
    komi: 6.5,
    handicap: 0,
    rules: 'chinese',
    playerBlack: '',
    playerWhite: '',
    rankBlack: '',
    rankWhite: '',
    result: '',
    date: '',
    event: '',
    name: '',
    extra: {},
  };
}
