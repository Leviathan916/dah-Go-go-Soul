import type { BoardSize, Color, DisplayRuleId, GoRules, HandicapKind, Move, Point, RuleResolution, RuleResolutionSource, SetupStones, Stone } from './types';
import { opposite } from './types';

export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;
const code = (c: Color): number => (c === 'B' ? BLACK : WHITE);

/** 盘面快照。不可变约定：所有函数都返回新对象，不修改入参。 */
export interface Position {
  w: number;
  h: number;
  cells: Uint8Array;
  /** 该点棋子是第几手落下的（0 = 摆放子/空点），用于“显示手数” */
  order: Uint16Array;
  /** 当前禁入的打劫点（索引），-1 = 无 */
  ko: number;
  /** captures.B = 黑方已提白子数 */
  captures: { B: number; W: number };
  moveNumber: number;
  last: Move | null;
  next: Color;
}

export function emptyPosition(size: BoardSize, next: Color = 'B'): Position {
  const n = size.w * size.h;
  return { w: size.w, h: size.h, cells: new Uint8Array(n), order: new Uint16Array(n), ko: -1,
    captures: { B: 0, W: 0 }, moveNumber: 0, last: null, next };
}

export function clonePosition(p: Position): Position {
  return { ...p, cells: p.cells.slice(), order: p.order.slice(), captures: { ...p.captures } };
}

function neighbors(pos: Position, i: number): number[] {
  const x = i % pos.w, y = (i / pos.w) | 0, out: number[] = [];
  if (x > 0) out.push(i - 1);
  if (x < pos.w - 1) out.push(i + 1);
  if (y > 0) out.push(i - pos.w);
  if (y < pos.h - 1) out.push(i + pos.w);
  return out;
}

/** 棋串及其气（迭代 BFS，不会爆栈） */
export function groupAt(pos: Position, start: number): { stones: number[]; liberties: number[] } {
  const color = pos.cells[start];
  const stones = [start], seen = new Set<number>(stones), libs = new Set<number>();
  for (let k = 0; k < stones.length; k++) {
    for (const n of neighbors(pos, stones[k]!)) {
      const c = pos.cells[n];
      if (c === EMPTY) libs.add(n);
      else if (c === color && !seen.has(n)) { seen.add(n); stones.push(n); }
    }
  }
  return { stones, liberties: [...libs] };
}

export type PlayFailure = 'out-of-bounds' | 'occupied' | 'suicide' | 'ko' | 'superko';
export type PlayResult =
  | { ok: true; pos: Position; captured: number }
  | { ok: false; reason: PlayFailure };

/**
 * 落子：提子、禁自杀、简单劫（单子提单子）。
 * 超级劫（superko）不在此判断，交给 KataGo 按规则处理。
 * force=true 用于宽容导入 SGF：忽略占位/劫/自杀（自杀则移除己方棋串）。
 */
export function playMove(pos: Position, move: Move, opts: { force?: boolean } = {}): PlayResult {
  const next = clonePosition(pos);
  next.moveNumber = pos.moveNumber + 1;
  next.last = move;
  next.next = opposite(move.color);
  next.ko = -1;
  if (!move.point) return { ok: true, pos: next, captured: 0 };

  const { x, y } = move.point;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= pos.w || y >= pos.h)
    return { ok: false, reason: 'out-of-bounds' };
  const i = y * pos.w + x;
  if (!opts.force) {
    if (pos.cells[i] !== EMPTY) return { ok: false, reason: 'occupied' };
    if (i === pos.ko && move.color === pos.next) return { ok: false, reason: 'ko' };
  }

  const foe = code(opposite(move.color));
  next.cells[i] = code(move.color);
  next.order[i] = next.moveNumber;

  const captured: number[] = [];
  const checked = new Set<number>();
  for (const n of neighbors(next, i)) {
    if (next.cells[n] !== foe || checked.has(n)) continue;
    const g = groupAt(next, n);
    g.stones.forEach((s) => checked.add(s));
    if (g.liberties.length === 0) captured.push(...g.stones);
  }
  for (const s of captured) { next.cells[s] = EMPTY; next.order[s] = 0; }
  next.captures[move.color] += captured.length;

  const own = groupAt(next, i);
  if (own.liberties.length === 0) {
    if (!opts.force) return { ok: false, reason: 'suicide' };
    for (const s of own.stones) { next.cells[s] = EMPTY; next.order[s] = 0; }
  } else if (captured.length === 1 && own.stones.length === 1 && own.liberties.length === 1) {
    next.ko = captured[0]!;
  }
  return { ok: true, pos: next, captured: captured.length };
}

/** 应用 AB/AW/AE 摆放子 */
export function applySetup(pos: Position, setup: SetupStones): Position {
  const next = clonePosition(pos);
  const put = (pts: Point[], v: number) => {
    for (const p of pts) {
      if (p.x < 0 || p.y < 0 || p.x >= pos.w || p.y >= pos.h) continue;
      next.cells[p.y * pos.w + p.x] = v;
      next.order[p.y * pos.w + p.x] = 0;
    }
  };
  put(setup.B, BLACK); put(setup.W, WHITE); put(setup.E, EMPTY);
  next.ko = -1;
  return next;
}

/** 标准让子位置（仅方形盘）。9 路最多 5 子，偶数路盘最多 4 子。 */
export function handicapPoints(size: BoardSize, n: number): Point[] {
  if (size.w !== size.h || n < 2 || size.w < 7) return [];
  const s = size.w, off = s >= 13 ? 3 : 2, lo = off, hi = s - 1 - off, mid = (s - 1) / 2;
  const odd = s % 2 === 1;
  const max = odd ? (s >= 13 ? 9 : 5) : 4;
  if (n > max) return [];
  const P = (x: number, y: number): Point => ({ x, y });
  const corners = [P(hi, lo), P(lo, hi), P(hi, hi), P(lo, lo)];
  const pts: Point[] = corners.slice(0, Math.min(n, 4));
  if (n >= 6) pts.push(P(lo, mid), P(hi, mid));
  if (n >= 8) pts.push(P(mid, lo), P(mid, hi));
  if (odd && (n === 5 || n === 7 || n === 9)) pts.push(P(mid, mid));
  return pts;
}

export function positionGrid(pos: Position): Stone[][] {
  const g: Stone[][] = [];
  for (let y = 0; y < pos.h; y++) {
    const row: Stone[] = [];
    for (let x = 0; x < pos.w; x++) {
      const c = pos.cells[y * pos.w + x];
      row.push(c === BLACK ? 'B' : c === WHITE ? 'W' : null);
    }
    g.push(row);
  }
  return g;
}

export function positionStones(pos: Position): { color: Color; point: Point }[] {
  const out: { color: Color; point: Point }[] = [];
  for (let i = 0; i < pos.cells.length; i++) {
    const c = pos.cells[i];
    if (c !== EMPTY) out.push({ color: c === BLACK ? 'B' : 'W', point: { x: i % pos.w, y: (i / pos.w) | 0 } });
  }
  return out;
}

/** 非法着法的中文说明（用于 SGF 导入报告与教练工具错误信息）。 */
export function playFailureMessage(reason: PlayFailure): string {
  switch (reason) {
    case 'occupied': return '该交叉点已有棋子';
    case 'ko': return '打劫禁着（不能立即提回）';
    case 'superko': return '全局同形再现（中国规则 2002 禁止）';
    case 'suicide': return '自杀手（落子后己方棋串无气）';
    case 'out-of-bounds': return '坐标越界';
  }
}


/* ───────── 结构化规则 → KataGo 规则名（整改手册任务 8） ───────── */

export class RulesMappingError extends Error {
  readonly code = 'RULES_UNSUPPORTED';
  constructor(message: string) {
    super(message);
    this.name = 'RulesMappingError';
  }
}

/** 已建立精确映射、可双向往返的规则组合。 */
export const SUPPORTED_GO_RULES: ReadonlyArray<{ rules: GoRules; kataGo: string }> = [
  { rules: { scoring: 'area', ko: 'positional', suicide: false, komi: 0 }, kataGo: 'chinese' },
  { rules: { scoring: 'territory', ko: 'simple', suicide: false, komi: 0 }, kataGo: 'japanese' },
  { rules: { scoring: 'area', ko: 'positional', suicide: true, komi: 0 }, kataGo: 'tromp-taylor' },
];

const keyOf = (r: Pick<GoRules, 'scoring' | 'ko' | 'suicide'>): string => `${r.scoring}/${r.ko}/${r.suicide}`;

const RULE_MAP = new Map<string, string>(SUPPORTED_GO_RULES.map((entry) => [keyOf(entry.rules), entry.kataGo]));

/**
 * 内部规则模型 → KataGo 规则名。
 * 没有精确对应关系时抛 RulesMappingError（明确列出原因与支持的组合），绝不静默回退。
 */
export function toKataGoRules(rules: GoRules): string {
  if (!Number.isFinite(rules.komi)) throw new RulesMappingError(`komi 必须是有限数字，收到 ${String(rules.komi)}`);
  if (rules.scoring !== 'area' && rules.scoring !== 'territory') {
    throw new RulesMappingError(`未知 scoring: ${String(rules.scoring)}`);
  }
  if (rules.ko !== 'simple' && rules.ko !== 'positional' && rules.ko !== 'situational') {
    throw new RulesMappingError(`未知 ko: ${String(rules.ko)}`);
  }
  if (typeof rules.suicide !== 'boolean') throw new RulesMappingError('suicide 必须是布尔值');
  const mapped = RULE_MAP.get(keyOf(rules));
  if (!mapped) {
    const supported = SUPPORTED_GO_RULES.map((entry) => entry.kataGo).join(', ');
    throw new RulesMappingError(
      `规则组合 scoring=${rules.scoring}, ko=${rules.ko}, suicide=${rules.suicide} 无法精确映射到 KataGo 规则` +
      `（当前只支持：${supported}）；不会回退为中国规则`,
    );
  }
  return mapped;
}

/** KataGo 规则名 → 内部规则模型；只接受已建立精确映射的名字。 */
export function fromKataGoRules(name: string, komi: number): GoRules {
  const key = name.trim().toLowerCase().replace(/[\s_]+/g, '-');
  const canonical = key === 'cn' ? 'chinese' : key === 'jp' ? 'japanese' : key === 'tt' || key === 'tromptaylor' ? 'tromp-taylor' : key;
  const entry = SUPPORTED_GO_RULES.find((item) => item.kataGo === canonical);
  if (!entry) {
    throw new RulesMappingError(
      `KataGo 规则 "${name}" 没有建立到内部规则模型 (${SUPPORTED_GO_RULES.map((e) => e.kataGo).join(', ')}) 的精确映射，拒绝静默转换`,
    );
  }
  if (!Number.isFinite(komi)) throw new RulesMappingError(`komi 必须是有限数字，收到 ${String(komi)}`);
  return { ...entry.rules, komi };
}

/** 把 SGF/配置里的规则名规整成 KataGo 规则名（严格；不支持会抛错）。 */
export function normalizeRules(ru: string): string {
  const parsed = fromKataGoRules(ru, 0);
  return toKataGoRules(parsed);
}


export interface DetectedRuleOutcome {
  engineRules: 'chinese' | 'japanese' | 'tromp-taylor';
  komi: number;
  resolution: RuleResolution;
}

function matchExplicitRule(rawRu: string): { engineRules: 'chinese' | 'japanese' | 'tromp-taylor'; displayRule: DisplayRuleId } | null {
  const key = rawRu.trim().toLowerCase().replace(/[\s_（）()]+/g, '');
  if (!key) return null;
  if (key === 'cn' || key === 'chinese' || key === 'zh' || key === 'zhongguo' || key === '中国' || key === '中国规则' || key === '中国围棋规则' || key === '中国规则2002' || key === 'chinese2002') {
    return { engineRules: 'chinese', displayRule: 'chinese' };
  }
  if (key === 'jp' || key === 'japanese' || key === 'nihon' || key === '日本' || key === '日本规则' || key === '日韩' || key === '日韩规则') {
    return { engineRules: 'japanese', displayRule: 'japanese' };
  }
  if (key === 'kr' || key === 'korean' || key === 'hanguk' || key === '韩国' || key === '韩国规则') {
    return { engineRules: 'japanese', displayRule: 'korean' };
  }
  if (key === 'tt' || key === 'tromptaylor' || key === 'tromp-taylor') {
    return { engineRules: 'tromp-taylor', displayRule: 'tromp-taylor' };
  }
  return null;
}

/**
 * 单一权威规则自动识别入口（由 parseSgf 与宿主导入复用）：
 * - 优先识别明确 RU（支持中/日/韩/Tromp-Taylor 中英文别名）
 * - 缺失 RU 时按 HA>=2 → KM[0]让先 → KM[7.5]中国 / 非7.5日韩 → 回退中国7.5
 * - 明确 KM 始终优先于规则默认贴目
 */
export function resolveGameRules(params: {
  rawRules?: string;
  komi?: number;
  hasExplicitKomi: boolean;
  handicap: number;
  firstMoveColor?: Color;
  playerToMove?: Color | null;
}): DetectedRuleOutcome {
  const rawRules = params.rawRules?.trim() ?? '';
  const handicap = Number.isFinite(params.handicap) && params.handicap >= 2 ? Math.floor(params.handicap) : 0;
  const hasExplicitKomi = params.hasExplicitKomi && params.komi !== undefined && Number.isFinite(params.komi);
  const explicitKomi = hasExplicitKomi ? (params.komi as number) : undefined;
  const warnings: string[] = [];

  const matched = rawRules ? matchExplicitRule(rawRules) : null;
  if (rawRules && !matched) {
    warnings.push(`未能识别规则「${rawRules}」，已按棋谱参数自动推断`);
  }

  const nextColor: Color = params.playerToMove ?? params.firstMoveColor ?? (handicap >= 2 ? 'W' : 'B');
  const isSen = handicap === 0 && explicitKomi === 0 && nextColor === 'B';
  const handicapKind: HandicapKind = handicap >= 2 ? 'handicap' : (isSen ? 'sen' : 'none');

  let engineRules: 'chinese' | 'japanese' | 'tromp-taylor';
  let displayRule: DisplayRuleId;
  let source: RuleResolutionSource;

  if (matched) {
    engineRules = matched.engineRules;
    displayRule = matched.displayRule;
    source = 'ru';
  } else if (handicap >= 2) {
    engineRules = 'chinese';
    displayRule = 'chinese';
    source = 'handicap';
  } else if (isSen) {
    engineRules = 'chinese';
    displayRule = 'chinese';
    source = 'sen';
  } else if (explicitKomi !== undefined) {
    if (explicitKomi === 7.5) {
      engineRules = 'chinese';
      displayRule = 'chinese';
    } else {
      engineRules = 'japanese';
      displayRule = 'japanese';
    }
    source = 'km';
  } else {
    engineRules = 'chinese';
    displayRule = 'chinese';
    source = 'fallback';
    warnings.push('未能从棋谱判断规则，已使用中国默认');
  }

  const defaultKomi = handicap >= 2 ? 0.5 : (engineRules === 'japanese' ? 6.5 : 7.5);
  const komi = explicitKomi !== undefined ? explicitKomi : defaultKomi;

  return {
    engineRules,
    komi,
    resolution: {
      source,
      displayRule,
      ...(rawRules ? { rawRules } : {}),
      hasExplicitKomi,
      handicapKind,
      ...(warnings.length ? { warnings } : {}),
    },
  };
}
