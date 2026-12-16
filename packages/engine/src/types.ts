import type { Color, Evaluation, GoRules, MovePoint, PositionSpec } from '@gosoul/core';

/** KataGo 报告胜率/目差/领地时所用的视角（本服务会统一换算为黑方视角） */
export type ReportAs = 'BLACK' | 'WHITE' | 'SIDETOMOVE';

export interface KataGoConfig {
  /** katago 可执行文件（绝对路径，或 PATH 中的命令名） */
  executable: string;
  /** 模型权重 .bin.gz */
  modelPath: string;
  /** analysis.cfg */
  configPath: string;
  /** 放在 "analysis" 之前的参数，用于包装启动（如 wsl.exe / docker / 测试用的 mock 脚本） */
  prefixArgs: string[];
  /** 追加在命令行末尾的参数 */
  extraArgs: string[];
  /** 通过 -override-config 传入的配置键值（覆盖 analysis.cfg） */
  overrides: Record<string, string | number | boolean>;
  cwd?: string;
  env?: Record<string, string>;
  /** 强制 KataGo 使用的汇报视角；默认 BLACK。无论取何值，输出都会归一为黑方视角 */
  reportAs: ReportAs;
  startupTimeoutMs: number;
  gracefulStopMs: number;
  /** 0 = 关闭周期性健康检查 */
  healthCheckIntervalMs: number;
  healthTimeoutMs: number;
  /** 在 restartWindowMs 内最多自动重启几次，超过则进入 failed */
  maxRestarts: number;
  restartWindowMs: number;
  restartBackoffMs: number;
  /** 同时在途（已发给 KataGo）的查询数；其余在本地排队，可零成本取消 */
  maxInFlight: number;
  /** 引擎崩溃时，同一查询最多被发送几次 */
  maxAttempts: number;
  defaultMaxVisits: number;
  defaultPVLen: number;
  /**
   * 可选的默认结构化规则（用于配置校验/UI 展示）。
   * 分析请求仍以 PositionSpec.rules 为准；这里填了就必须能精确映射到 KataGo 规则。
   */
  rules?: GoRules;
}

export interface AllowMovesSpec {
  player: Color;
  moves: MovePoint[];
  /** KataGo 必填；默认 1（只在根节点强制该着手，之后正常搜索） */
  untilDepth?: number;
}

export interface AnalyzeOptions {
  maxVisits?: number;
  includeOwnership?: boolean;
  analysisPVLen?: number;
  /** 只保留前 N 个候选点 */
  topN?: number;
  /** 数值越大越先发送（同时透传给 KataGo 的 priority） */
  priority?: number;
  /**
   * 同一 lane 内“后来者胜”：新请求提交时，旧的（排队中或在途）会被取消。
   * 典型用法：快速翻谱时 lane: 'live'。
   */
  lane?: string;
  /** 延迟发送，期间被同 lane 请求顶替则根本不会发给引擎 */
  debounceMs?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** >0 时开启搜索中途回报，经 onPartial 通知（isFinal=false） */
  reportDuringSearchEvery?: number;
  onPartial?: (ev: Evaluation) => void;
  overrideSettings?: Record<string, unknown>;
  /** 定向补算指定候选着手（用于同根复盘补齐未进前 N 的实战手） */
  allowMoves?: AllowMovesSpec[];
}

export interface AnalyzeTurnsOptions extends Omit<AnalyzeOptions, 'onPartial' | 'reportDuringSearchEvery' | 'debounceMs'> {
  /** 每完成一个局面回调一次 */
  onTurn?: (turn: number, ev: Evaluation, done: number, total: number) => void;
}

export type EngineState = 'stopped' | 'starting' | 'ready' | 'restarting' | 'stopping' | 'failed';

/** 上层（教练桥、UI 控制器）只依赖这个接口，便于用假引擎测试 */
export interface AnalysisEngine {
  readonly state: EngineState;
  /** 分析 spec 走完全部 moves 之后的局面 */
  analyze(spec: PositionSpec, opts?: AnalyzeOptions): Promise<Evaluation>;
  /** 一次查询分析多个局面（turn = 已走手数），结果顺序与 turns 一致 */
  analyzeTurns(spec: PositionSpec, turns: number[], opts?: AnalyzeTurnsOptions): Promise<Evaluation[]>;
}

export interface HealthInfo {
  version: string;
  gitHash: string;
  latencyMs: number;
  inFlight: number;
  pending: number;
  restarts: number;
}
