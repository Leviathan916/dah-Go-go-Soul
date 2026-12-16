/**
 * go-core 公共类型。
 * 坐标约定：x = 列（0 为最左），y = 行（0 为最上），与 SGF 一致。
 * 引擎评估一律统一为「黑方视角」：winrate = 黑胜率，scoreLead > 0 表示黑领先。
 */
export type Color = 'B' | 'W';
export const opposite = (c: Color): Color => (c === 'B' ? 'W' : 'B');

export interface Point { x: number; y: number }
/** null 表示 pass（停一手） */
export type MovePoint = Point | null;
export interface Move { color: Color; point: MovePoint }
export interface BoardSize { w: number; h: number }
export type Stone = Color | null;

export const samePoint = (a: MovePoint, b: MovePoint): boolean =>
  a === b || (!!a && !!b && a.x === b.x && a.y === b.y);

export type MarkerKind = 'TR' | 'SQ' | 'CR' | 'MA' | 'LB';
export interface Marker { kind: MarkerKind; point: Point; label?: string }
/** SGF 的 AB / AW / AE */
export interface SetupStones { B: Point[]; W: Point[]; E: Point[] }

/**
 * 结构化规则配置（整改手册任务 8）。
 * 注意：这是**内部模型**，不是 KataGo 全部规则的一一映射；
 * 传给引擎前必须经过 toKataGoRules()，无法精确映射的组合要报错，不能静默回退。
 */
export interface GoRules {
  scoring: 'area' | 'territory';
  ko: 'simple' | 'positional' | 'situational';
  suicide: boolean;
  komi: number;
}

export const DEFAULT_GO_RULES: GoRules = { scoring: 'area', ko: 'positional', suicide: false, komi: 7.5 };

export type RuleResolutionSource = 'ru' | 'km' | 'handicap' | 'sen' | 'fallback';
export type DisplayRuleId = 'chinese' | 'japanese' | 'korean' | 'tromp-taylor';
export type HandicapKind = 'none' | 'sen' | 'handicap';

export interface RuleResolution {
  /** 规则判定依据：ru=明确RU, km=无RU按KM推断, handicap=让子局, sen=让先局, fallback=无法判断回退 */
  source: RuleResolutionSource;
  /** 展示用规则（区分 japanese 与 korean，底层引擎规则在 GameInfo.rules） */
  displayRule: DisplayRuleId;
  /** 原始 SGF 的 RU 字段（若存在） */
  rawRules?: string;
  /** 原始 SGF 是否包含有效 KM */
  hasExplicitKomi: boolean;
  /** 让子类型：none=分先/摆谱, sen=让先(无HA且KM=0且黑先), handicap=让子(HA>=2) */
  handicapKind: HandicapKind;
  /** 用户是否已在工作台手动覆盖贴目 */
  manualKomi?: boolean;
  /** 自动识别与让子校验告警 */
  warnings?: string[];
}

export interface GameInfo {
  size: BoardSize;
  komi: number;
  handicap: number;
  /** SGF 原始规则名（如 "Japanese"）；传给引擎前请用 normalizeRules()（严格模式，不支持会报错） */
  rules: string;
  playerBlack: string;
  playerWhite: string;
  rankBlack: string;
  rankWhite: string;
  result: string;
  date: string;
  event: string;
  name: string;
  /** 未识别的根节点属性，原样往返保存 */
  extra: Record<string, string[]>;
  /** 规则自动识别与让先/让子元信息（可选，向后兼容） */
  ruleResolution?: RuleResolution;
}

export function defaultInfo(partial: Partial<GameInfo> = {}): GameInfo {
  return {
    size: { w: 19, h: 19 }, komi: 7.5, handicap: 0, rules: 'chinese',
    playerBlack: '', playerWhite: '', rankBlack: '', rankWhite: '',
    result: '', date: '', event: '', name: '', extra: {}, ...partial,
  };
}

/** 引擎无关的候选点 */
export interface Candidate {
  move: MovePoint;
  /** GTP 写法，如 "D4" / "pass" */
  gtp: string;
  order: number;
  visits: number;
  /** 黑方胜率 0..1（走这一手并按 PV 进行之后） */
  winrate: number;
  /** 黑方领先目数 */
  scoreLead: number;
  prior: number;
  lcb?: number;
  /** 变化图，首项即 move 本身 */
  pv: MovePoint[];
}

/**
 * 评估数据的来源与置信信息（整改手册任务 1 的统一数据契约）。
 * 约定：
 * - 视角固定为黑方（BLACK），scoreLead > 0 表示黑领先；
 * - winrate 是 0..1 的小数，scoreLead 单位是目；
 * - rules / komi 必须与产生该评估时实际使用的配置一致；
 * - engineVersion / modelId 未知时留空，禁止伪造。
 */
export interface EvaluationMetadata {
  perspective: 'BLACK';
  scoreUnit: 'points';
  winrateUnit: 'fraction';
  engineVersion?: string;
  modelId?: string;
  rules: string;
  komi: number;
  isFinal: boolean;
  visits: number;
  /** 评估生成时间（毫秒时间戳） */
  analyzedAt: number;
}

/** 引擎无关的局面评估（黑方视角） */
export interface Evaluation {
  /** 相对 PositionSpec 起点已走的手数 */
  turn: number;
  toPlay: Color;
  visits: number;
  winrate: number;
  scoreLead: number;
  candidates: Candidate[];
  /** 行优先（y*w+x），+1 = 黑方领地，-1 = 白方领地 */
  ownership?: number[];
  /** false 表示搜索中的中间结果 */
  isFinal: boolean;
  size: BoardSize;
  /** 数据契约：视角、单位、规则、贴目与来源信息 */
  metadata: EvaluationMetadata;
}

/** 发给引擎的局面描述：起始盘面 + 之后的着手序列 */
export interface PositionSpec {
  size: BoardSize;
  komi: number;
  rules: string;
  initialStones: { color: Color; point: Point }[];
  initialPlayer: Color;
  moves: Move[];
  /** nodeIds[k] = 走完第 k 手后对应的棋谱节点（0 = 起始局面） */
  nodeIds: string[];
}

/** 第 turn 手之前轮到谁走 */
export function toPlayAt(spec: Pick<PositionSpec, 'moves' | 'initialPlayer'>, turn: number): Color {
  return turn <= 0 ? spec.initialPlayer : opposite(spec.moves[turn - 1]!.color);
}
