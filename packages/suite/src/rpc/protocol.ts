/**
 * 前端 ↔ 宿主 RPC 协议（整改手册任务 9）。
 *
 * 传输无关：请求/响应/事件都是纯 JSON；具体走同进程、HTTP 还是别的由
 * `@gosoul/dsh-adapter` 的 transport 决定。权威棋局只在宿主侧（Game 的唯一所有者）。
 */

import type { Color, Evaluation, GameInfo, GameSnapshot, Point } from '@gosoul/core';
import type { EngineState } from '@gosoul/engine';
import type { EvaluationReport, ReviewUiReportPayload } from '@gosoul/evaluator';
import type { CommentaryDepth, CommentaryResult, CommentaryTask, EvidenceValidationResult } from '@gosoul/commentary';
import type { GoRpcEvent, GoRpcRequest, GoRpcResponse } from '@gosoul/dsh-adapter';

export type { GoRpcEvent, GoRpcRequest, GoRpcResponse };

export type GoRpcMethod =
  | 'snapshot'
  | 'sync'
  | 'navigate'
  | 'play'
  | 'loadSgf'
  | 'exportSgf'
  | 'setName'
  | 'deleteNode'
  | 'promoteVariation'
  | 'analyze'
  | 'cancel'
  | 'cancelAll'
  | 'review'
  | 'reviewReport'
  | 'cancelReviewReport'
  | 'engineStatus'
  | 'engineStart'
  | 'engineStop'
  | 'engineRestart'
  | 'setInfo'
  | 'requestAnalysis'
  | 'cancelAnalysis'
  | 'setAutoAnalyze'
  | 'setLiveOptions'
  | 'libraryList'
  | 'librarySave'
  | 'libraryLoad'
  | 'libraryDelete'
  | 'libraryRename'
  | 'libraryOpen'
  | 'libraryImportUrl'
  | 'libraryImportCancel'
  | 'deployStatus'
  | 'deployInstall'
  | 'tsumegoPackList'
  | 'tsumegoPackInstall'
  | 'tsumegoPackLoad'
  | 'commentaryExplainMove'
  | 'commentaryExplainGame'
  | 'commentaryFollowUp'
  | 'commentaryApplyPv'
  | 'commentaryLlmConfig';

export interface SnapshotStamp {
  bootId: string;
  docEpoch: number;
  rev: number;
  treeRev?: number;
}

export interface SnapshotPayload {
  snapshot: GameSnapshot;
  analysisRevision: number;
  stamp?: SnapshotStamp;
}

export interface LibraryOpenPayload { id: string; restore?: 'start' }
export interface LibraryOpenResult extends SnapshotPayload { entry: LibraryEntryPayload; sgfHash: string; stamp: SnapshotStamp }

/** 引擎/分析面板用的只读状态；全部来自真实引擎，不做推测 */
export interface EngineLogEntry {
  ts: number;
  level: 'info' | 'warn' | 'error';
  text: string;
}

export interface LiveOptionsView {
  maxVisits: number;
  topN: number;
  includeOwnership: boolean;
  partialEverySec: number;
  debounceMs: number;
}

export interface EngineStatusPayload {
  state: EngineState;
  pid?: number;
  error?: string;
  queue: { pending: number; inFlight: number; delayed: number };
  /** 只读模型/后端标签（来自插件配置与真实 query_version） */
  model?: string;
  backend?: string;
  version?: string;
  recentLogs: EngineLogEntry[];
  autoAnalyze: boolean;
  autoVersion?: number;
  explanationGeneration?: number;
  live: LiveOptionsView;
}

export interface BoardSyncPayload extends SnapshotPayload {
  seq: number;
  /** SGF 自带的原始贴目/规则，用于“棋谱原始值 vs 当前生效值”提示 */
  sourceInfo: GameInfo;
  engine: EngineStatusPayload;
}

export interface SyncPayload extends BoardSyncPayload {
  sgf: string;
  evaluations: Array<{ nodeId: string; analysisRevision: number; evaluation: Evaluation }>;
}

export interface SetInfoPayload {
  komi?: number;
  rules?: string;
  manualKomi?: boolean;
  playerBlack?: string;
  playerWhite?: string;
  result?: string;
  name?: string;
  date?: string;
  event?: string;
}

export interface SetInfoResult extends SnapshotPayload {
  /** 生效之后的棋局信息 */
  info: GameInfo;
  sourceInfo: GameInfo;
}

export interface RequestAnalysisPayload {
  nodeId?: string;
  /** navigate/research-move 可能被“自动分析”开关拦截；manual/settings 是明确动作，始终执行 */
  reason?: 'navigate' | 'research-move' | 'manual' | 'settings';
  mode?: string;
  maxVisits?: number;
}

export interface RequestAnalysisResult { queued: boolean; skipped?: 'auto-off' | 'kifu-mode' | 'untrusted' | 'engine-not-ready' }
export interface SetAutoAnalyzePayload { enabled: boolean }
export interface SetLiveOptionsPayload {
  maxVisits?: number;
  topN?: number;
  includeOwnership?: boolean;
  partialEverySec?: number;
  debounceMs?: number;
}

export interface NavigatePayload {
  nodeId: string;
  /** Older clients omit both. A guarded navigation must match the active document. */
  bootId?: string;
  docEpoch?: number;
  knownTreeRev?: number;
}
export interface SetNamePayload { nodeId: string; name: string }
export interface DeleteNodePayload { nodeId: string }
export interface PlayPayload { point: Point | null; color?: Color }
export interface LoadSgfPayload { sgf: string; mode?: 'strict' | 'lenient'; defaultRules?: 'chinese'; cursorPath?: Array<{ color: 'B' | 'W'; point: { x: number; y: number } | null }> }
export interface ExportSgfPayload { sgf: string }

export interface AnalyzePayload {
  nodeId?: string;
  maxVisits?: number;
  includeOwnership?: boolean;
  topN?: number;
  pvLength?: number;
}

export interface AnalyzeResult {
  nodeId: string;
  analysisRevision: number;
  evaluation: Evaluation;
}

export interface CancelPayload { targetRequestId: string }

export interface EvaluationEventPayload {
  nodeId: string;
  analysisRevision: number;
  /** 分析发起时的棋局世代；换局后旧结果不得覆盖新棋盘 */
  docEpoch?: number;
  evaluation: Evaluation;
  /** false 表示分析期间棋局配置已变，结果只返回给调用方、不写入缓存 */
  persisted: boolean;
}

export interface ReviewPayload {
  quickVisits?: number;
  deepVisits?: number;
  keyMoves?: number;
  side?: 'both' | Color;
  fromMove?: number;
  toMove?: number;
  includeDecided?: boolean;
  annotate?: boolean;
}


export interface LibrarySavePayload { name?: string; sgf: string; source?: 'study' | 'review' | 'import'; cursorNodeId?: string; cursorPath?: Array<{ color: 'B' | 'W'; point: { x: number; y: number } | null }> }
export interface LibraryIdPayload { id: string }
export interface LibraryRenamePayload { id: string; name: string }
export interface LibraryEntryPayload {
  id: string; name: string; source: string; createdAt: string; size: number; moveCount: number; mainlineCount?: number; boardSize: number; black: string; white: string; cursorNodeId?: string; cursorPath?: Array<{ color: 'B' | 'W'; point: { x: number; y: number } | null }>;
  cursorMoveNumber?: number;
}
export interface LibraryLoadResult { entry: LibraryEntryPayload; sgf: string }

export interface DeployStatusPayload { status: string; task_id: string | null; version?: string; installDir?: string; executable?: string; modelPath?: string; error?: string; message: string }

export interface ReviewReportPayload {
  targetNodeId?: string;
  maxVisits?: number;
}

export interface CancelReviewReportPayload {
  targetRequestId?: string;
}

export interface ReviewReportResult {
  report: EvaluationReport;
  payload: ReviewUiReportPayload;
  analysisRevision: number;
  stamp: SnapshotStamp;
  requestId: string;
}

export interface ReviewProgressEventPayload {
  requestId: string;
  phase: 'analysis' | 'supplement' | 'done';
  done: number;
  total: number;
}


export interface CommentaryExplainMovePayload {
  nodeId?: string;
  docEpoch?: number;
  fillMissing?: boolean;
  minVisits?: number;
  depth?: CommentaryDepth;
}

export interface CommentaryExplainResultPayload {
  task: CommentaryTask;
  result?: CommentaryResult;
  validation: EvidenceValidationResult;
  error?: string;
}

export interface CommentaryExplainGamePayload {
  report?: EvaluationReport;
  docEpoch?: number;
  maxKeyMoves?: number;
}

export interface CommentaryExplainGameResultPayload {
  moves: CommentaryExplainResultPayload[];
}

export interface CommentaryFollowUpPayload {
  nodeId: string;
  analysisRevision: number;
  docEpoch?: number;
  priorSummary: string;
  question: string;
}

export interface CommentaryFollowUpResultPayload {
  answer: string;
  task: CommentaryTask;
}

export interface CommentaryApplyPvPayload {
  nodeId: string;
  candidateGtp: string;
  analysisRevision: number;
  docEpoch?: number;
}

export interface CommentaryLlmConfigPayload {
  action: 'get' | 'set' | 'test';
  provider?: string;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  timeoutMs?: number;
}

export type CommentaryLlmConfigResult =
  | { action: 'get'; config: import('../commentary-service').CommentaryLlmPublicConfig }
  | { action: 'set'; config: import('../commentary-service').CommentaryLlmPublicConfig }
  | { action: 'test'; result: { ok: boolean; provider: string; model?: string; message: string } };
