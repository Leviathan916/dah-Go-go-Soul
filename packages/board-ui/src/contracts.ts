/**
 * 工作台与宿主之间的窄接口。
 *
 * UI 只依赖这里的结构类型：它可以被本地 Game/假引擎实现（demo、单测），
 * 也可以被浏览器里的 RemoteGame + HTTP RPC 实现，绝不直接访问 Node 子进程。
 */
import type { Color, GameInfo, GameSnapshot, Point } from '@gosoul/core';

/** 引擎六种状态；与 katago-service 的 EngineState 保持一致 */
export type EngineStateView = 'stopped' | 'starting' | 'ready' | 'restarting' | 'stopping' | 'failed';

export interface EngineLogView {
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

/** 只读引擎摘要；全部来自宿主的真实状态订阅 */
export interface EngineStatusView {
  state: EngineStateView;
  pid?: number;
  error?: string;
  queue: { pending: number; inFlight: number; delayed: number };
  model?: string;
  backend?: string;
  version?: string;
  recentLogs?: EngineLogView[];
  autoAnalyze?: boolean;
  autoVersion?: number;
  explanationGeneration?: number;
  live?: LiveOptionsView;
}

export type AnalysisReason = 'navigate' | 'research-move' | 'manual' | 'settings';

export interface WorkbenchSettings {
  komi: number;
  rules: string;
}

export interface WorkbenchHost {
  /** 需要分析某节点；宿主负责节流/取消，并把结果写入棋局评估缓存 */
  requestAnalysis?(req: { nodeId: string; reason: AnalysisReason; mode: string }): void;
  /** 用户点了“整盘复盘” */
  requestReview?(): void;
  cancelAnalysis?(): void;
  /** 手动分析当前局面（不受自动分析开关影响）；缺省时回退到 requestAnalysis(manual) */
  analyzeCurrent?(): void;
  /** 真实引擎状态（含队列/版本/最近日志） */
  getEngineStatus?(): EngineStatusView | undefined;
  subscribeEngineStatus?(listener: (status: EngineStatusView) => void): () => void;
  startEngine?(): void | Promise<void>;
  stopEngine?(): void | Promise<void>;
  restartEngine?(): void | Promise<void>;
  /** 应用棋局设置；返回 ok:false 时 UI 保留草稿并显示原因 */
  applySettings?(settings: WorkbenchSettings):
    | { ok: boolean; error?: string; info?: GameInfo; sourceInfo?: GameInfo }
    | void
    | Promise<{ ok: boolean; error?: string; info?: GameInfo; sourceInfo?: GameInfo } | void>;
  /** SGF 自带的原始贴目/规则（用于差异提示） */
  getSourceInfo?(): Partial<GameInfo> | undefined;
  setAutoAnalyze?(enabled: boolean): void;
  setLiveOptions?(opts: Partial<LiveOptionsView>): void;
}

/**
 * 工作台实际用到的棋局能力（Game 与 RemoteGame 都满足它）。
 * 用窄接口而不是具体类，避免浏览器侧被迫打包整棵 go-core 的写逻辑。
 */
export interface WorkbenchGame {
  readonly info: GameInfo;
  readonly analysisRevision?: number;
  readonly root: { id: string };
  readonly current: { id: string; children: Array<{ id: string }> };
  getSnapshot(): GameSnapshot;
  subscribe(listener: () => void): () => void;
  selectNode(nodeId: string): boolean | void;
  next(variation?: number): boolean;
  prev(): boolean;
  goToStart(): void;
  goToEnd(): void;
  play(point: Point | null, color?: Color): { ok: boolean; created?: boolean; node?: { id: string }; reason?: string };
  setName?(nodeId: string, name: string): boolean | void;
  deleteNode?(nodeId: string): boolean | void;
  setInfo?(patch: { komi?: number; rules?: string }): void;
  toSgf?(): string;
}
