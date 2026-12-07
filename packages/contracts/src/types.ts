/**
 * GoSoul 契约 v1。
 *
 * 设计原则：
 * - 只描述跨进程/跨模块的边界数据，不重复实现棋规；
 * - 字段只增不删；删除或改义必须升 CONTRACT_VERSION 并写迁移说明；
 * - 分析结果必须带 requestId / gameRevision / analysisRevision，防止旧结果覆盖新局面。
 */
import type { Evaluation, GameInfo, GameSnapshot, PositionSpec, TreeNodeView } from '@dsh-go/go-core';
import type { EngineState } from '@dsh-go/katago-service';

export const CONTRACT_VERSION = 1 as const;
export type SchemaVersion = typeof CONTRACT_VERSION;

/** 棋盘当前状态（= go-core 的 GameSnapshot，不另造一份） */
export type BoardState = GameSnapshot;

/** 棋谱记录：元数据 + SGF + 根节点 */
export interface GameRecord {
  schemaVersion: SchemaVersion;
  info: GameInfo;
  /** SGF 自带的原始贴目/规则（setInfo 不影响它） */
  sourceInfo: GameInfo;
  sgf: string;
  rootNodeId: string;
}

/** 变化树视图（= go-core 的 TreeNodeView） */
export type GameTree = TreeNodeView;

export interface AnalysisRequest {
  schemaVersion: SchemaVersion;
  requestId: string;
  position: PositionSpec;
  maxVisits?: number;
  topN?: number;
  includeOwnership?: boolean;
  pvLength?: number;
  /** 同 lane 后来者胜；UI 实时分析用 'live' */
  lane?: string;
}

export interface AnalysisResult {
  schemaVersion: SchemaVersion;
  requestId: string;
  /** 产生该结果时的棋局版本与规则版本 */
  gameRevision: number;
  analysisRevision: number;
  evaluation: Evaluation;
  engineVersion?: string;
  modelId?: string;
}

export interface EngineLogEntry {
  ts: number;
  level: 'info' | 'warn' | 'error';
  text: string;
}

export interface EngineStatus {
  schemaVersion: SchemaVersion;
  state: EngineState;
  pid?: number;
  error?: string;
  queue: { pending: number; inFlight: number; delayed: number };
  model?: string;
  backend?: string;
  version?: string;
  recentLogs?: EngineLogEntry[];
}

export interface SyncEnvelope {
  schemaVersion: SchemaVersion;
  board: BoardState;
  record: Pick<GameRecord, 'info' | 'sourceInfo' | 'sgf'>;
  analysisRevision: number;
  engine: EngineStatus;
}

/** 版本握手：不兼容时明确失败，不做隐式兼容 */
export function assertContractVersion(value: unknown): asserts value is SchemaVersion {
  if (value !== CONTRACT_VERSION) {
    throw new Error(`GoSoul 契约版本不兼容：期望 v${CONTRACT_VERSION}，收到 ${String(value)}`);
  }
}
