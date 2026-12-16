import { expandPointList, pointToSgf, sgfToPoint } from './coords';
import { applySetup, emptyPosition, handicapPoints, playFailureMessage, playMove, resolveGameRules, type PlayFailure, type Position } from './rules';
import { parseSgfCollection, propsToString, serializeRaw, SgfParseError, type RawNode } from './sgf';
import type { Color, GameInfo, Marker, MarkerKind, Move, SetupStones } from './types';
import { defaultInfo } from './types';

/** 棋谱树节点：分支树而非线性数组 */
export class GameNode {
  readonly id: string;
  parent: GameNode | null = null;
  children: GameNode[] = [];
  move: Move | null = null;
  setup: SetupStones | null = null;
  /** SGF PL：指定下一手轮到谁 */
  playerToMove: Color | null = null;
  comment = '';
  name = '';
  markers: Marker[] = [];
  /** 未识别属性原样保留 */
  extra: Record<string, string[]> = {};
  /** 解析阶段即非法的着法（坐标越界等）；原始属性保留在 extra 中，绝不替换成 pass */
  invalidMove?: { color: Color; raw: string; reason: 'invalid-coordinate'; message: string };
  /** 该节点或祖先含非法着法：局面不可信，禁止用于分析 */
  untrustedReason?: string;
  constructor(id: string) { this.id = id; }
}

export type SgfLoadMode = 'strict' | 'lenient';
export interface SgfLoadOptions { mode?: SgfLoadMode }

export type SgfIllegalReason = PlayFailure | 'wrong-turn' | 'invalid-coordinate';

/** 导入时发现的非法着法（宽容模式会保留节点并记录它）。 */
export interface InvalidMoveRecord {
  nodeId: string;
  /** 在所在分支上的手数（从 1 开始） */
  moveNumber: number;
  color: Color;
  /** 原始 SGF 坐标（坐标非法时保留，便于原样导出） */
  raw?: string;
  reason: SgfIllegalReason;
  message: string;
}

export class SgfIllegalMoveError extends Error {
  readonly record: InvalidMoveRecord;
  constructor(record: InvalidMoveRecord) {
    super(`第 ${record.moveNumber} 手 ${record.color}${record.raw ? `[${record.raw}]` : ''} 非法：${record.message}`);
    this.name = 'SgfIllegalMoveError';
    this.record = record;
  }
  get moveNumber(): number { return this.record.moveNumber; }
  get reason(): SgfIllegalReason { return this.record.reason; }
  get nodeId(): string { return this.record.nodeId; }
}

/** 分析/导出遇到不可信局面时抛出；UI 与教练必须据此拒绝给结果。 */
export class SgfUntrustedPositionError extends Error {
  readonly nodeId: string;
  readonly untrustedReason: string;
  constructor(nodeId: string, untrustedReason: string) {
    super(`节点 ${nodeId} 所在分支含非法着法（${untrustedReason}），不能作为可信局面分析`);
    this.name = 'SgfUntrustedPositionError';
    this.nodeId = nodeId;
    this.untrustedReason = untrustedReason;
  }
}

export interface ParsedGame {
  root: GameNode;
  info: GameInfo;
  warnings: string[];
  /** 下一个可用的节点序号 */
  nextId: number;
}

const ROOT_KEYS = new Set(['GM', 'FF', 'CA', 'SZ', 'KM', 'HA', 'RU', 'PB', 'PW', 'BR', 'WR', 'RE', 'DT', 'EV', 'GN', 'AP', 'ST']);
const NODE_KEYS = new Set(['B', 'W', 'AB', 'AW', 'AE', 'PL', 'C', 'N', 'TR', 'SQ', 'CR', 'MA', 'LB']);
const MARK_KINDS: MarkerKind[] = ['TR', 'SQ', 'CR', 'MA'];

function parseInfo(props: Record<string, string[]>, warnings: string[], firstChildProps?: Record<string, string[]>): GameInfo {
  const info = defaultInfo();
  const first = (k: string) => props[k]?.[0]?.trim() ?? '';
  const sz = first('SZ');
  if (sz) {
    const m = /^(\d+)(?::(\d+))?$/.exec(sz);
    const w = m ? Number(m[1]) : NaN, h = m ? Number(m[2] ?? m[1]) : NaN;
    if (!m || w < 1 || h < 1 || w > 52 || h > 52) throw new SgfParseError(`invalid SZ[${sz}]`, 0);
    info.size = { w, h };
  }
  const ha = Number(first('HA'));
  info.handicap = Number.isFinite(ha) && ha > 0 ? Math.floor(ha) : 0;
  const rawRu = first('RU');
  const km = first('KM');
  const kmNum = Number(km);
  // 与 setInfo 的范围保持一致；异常 KM（例如 375）不能污染整盘评估。
  const hasExplicitKomi = km !== '' && Number.isFinite(kmNum) && kmNum >= -100 && kmNum <= 100;
  if (km !== '' && Number.isFinite(kmNum) && !hasExplicitKomi) warnings.push(`ignored out-of-range KM[${km}]`);
  if (km !== '' && !Number.isFinite(Number(km))) warnings.push(`ignored invalid KM[${km}]`);

  const plRaw = first('PL');
  const pl = plRaw === 'B' || plRaw === 'W' ? plRaw : null;
  const firstMoveColor = props.B ? 'B' : props.W ? 'W' : firstChildProps?.B ? 'B' : firstChildProps?.W ? 'W' : undefined;

  const detected = resolveGameRules({
    rawRules: rawRu,
    komi: hasExplicitKomi ? kmNum : undefined,
    hasExplicitKomi,
    handicap: info.handicap,
    firstMoveColor,
    playerToMove: pl,
  });
  info.komi = detected.komi;
  info.rules = rawRu || detected.engineRules;
  info.ruleResolution = detected.resolution;
  info.playerBlack = first('PB'); info.playerWhite = first('PW');
  info.rankBlack = first('BR'); info.rankWhite = first('WR');
  info.result = first('RE'); info.date = first('DT'); info.event = first('EV'); info.name = first('GN');
  for (const [k, v] of Object.entries(props)) {
    if (!ROOT_KEYS.has(k) && !NODE_KEYS.has(k)) info.extra[k] = v;
  }
  return info;
}

function fillNode(node: GameNode, props: Record<string, string[]>, info: GameInfo, warnings: string[], isRoot: boolean): void {
  const size = info.size;
  for (const color of ['B', 'W'] as const) {
    const v = props[color]?.[0];
    if (v === undefined || node.move) continue;
    const point = sgfToPoint(v, size);
    if (point === undefined) {
      node.invalidMove = { color, raw: v, reason: 'invalid-coordinate', message: `坐标 ${v} 超出 ${size.w}x${size.h} 棋盘` };
      node.extra[color] = [v];
      warnings.push(`invalid ${color}[${v}]: kept as-is and marked untrusted`);
    } else {
      node.move = { color, point };
    }
  }
  const setup: SetupStones = {
    B: expandPointList(props.AB ?? [], size), W: expandPointList(props.AW ?? [], size), E: expandPointList(props.AE ?? [], size),
  };
  if (setup.B.length || setup.W.length || setup.E.length) node.setup = setup;
  const pl = props.PL?.[0];
  if (pl === 'B' || pl === 'W') node.playerToMove = pl;
  node.comment = (props.C ?? []).join('\n');
  node.name = props.N?.[0] ?? '';
  for (const kind of MARK_KINDS)
    for (const point of expandPointList(props[kind] ?? [], size)) node.markers.push({ kind, point });
  for (const lb of props.LB ?? []) {
    const at = lb.indexOf(':');
    if (at < 0) continue;
    const point = sgfToPoint(lb.slice(0, at), size);
    if (point) node.markers.push({ kind: 'LB', point, label: lb.slice(at + 1) });
  }
  for (const [k, v] of Object.entries(props)) {
    if (NODE_KEYS.has(k) || (isRoot && ROOT_KEYS.has(k))) continue;
    if (isRoot && k in info.extra) continue;
    node.extra[k] = v;
  }
  // 同一节点同时出现 B 与 W：保留 B，W 放入 extra，避免静默丢数据
  if (props.B && props.W) node.extra.W = props.W;
}

function build(rawRoot: RawNode, startId = 0): ParsedGame {
  const warnings: string[] = [];
  const info = parseInfo(rawRoot.props, warnings, rawRoot.children[0]?.props);
  let counter = startId;
  const mk = () => new GameNode(`n${counter++}`);
  const root = mk();
  fillNode(root, rawRoot.props, info, warnings, true);

  // 部分软件把第一手写在根节点里：拆成 根 + 子节点
  let attachTo = root;
  if (root.move) {
    const first = mk();
    first.move = root.move; root.move = null;
    first.parent = root; root.children.push(first);
    attachTo = first;
  }
  if (info.handicap >= 2 && !root.setup?.B.length && !root.setup?.W.length) {
    const pts = handicapPoints(info.size, info.handicap);
    if (pts.length) {
      root.setup = { B: pts, W: [], E: [] };
      warnings.push(`HA[${info.handicap}] without AB: placed standard handicap stones`);
      if (info.ruleResolution) {
        const cnMsg = `让 ${info.handicap} 子未提供 AB 摆子，已按标准星位补全`;
        info.ruleResolution = { ...info.ruleResolution, warnings: [...(info.ruleResolution.warnings ?? []), cnMsg] };
      }
    }
  } else if (info.handicap >= 2 && root.setup?.B.length && root.setup.B.length !== info.handicap) {
    const mismatchMsg = `HA[${info.handicap}] 与 AB(${root.setup.B.length} 子) 数量不一致，已按棋谱实际 AB 摆子加载`;
    warnings.push(mismatchMsg);
    if (info.ruleResolution) {
      info.ruleResolution = { ...info.ruleResolution, warnings: [...(info.ruleResolution.warnings ?? []), mismatchMsg] };
    }
  }

  const stack: [RawNode[], GameNode][] = [[rawRoot.children, attachTo]];
  while (stack.length) {
    const [rawChildren, parent] = stack.pop()!;
    for (const rc of rawChildren) {
      const node = mk();
      fillNode(node, rc.props, info, warnings, false);
      node.parent = parent; parent.children.push(node);
      stack.push([rc.children, node]);
    }
  }
  return { root, info, warnings, nextId: counter };
}

export function parseSgfAll(text: string): ParsedGame[] { return parseSgfCollection(text).map(build); }
/** startId：节点 id 起始序号；Game.loadSgf 用它保证同一个 Game 生命周期内 id 不重复 */
export function parseSgf(text: string, startId = 0): ParsedGame { return build(parseSgfCollection(text)[0]!, startId); }

function nodeProps(node: GameNode, info: GameInfo): Record<string, string[]> {
  const p: Record<string, string[]> = {};
  const size = info.size;
  if (node.move) p[node.move.color] = [pointToSgf(node.move.point)];
  if (node.playerToMove) p.PL = [node.playerToMove];
  if (node.setup) {
    if (node.setup.B.length) p.AB = node.setup.B.map(pointToSgf);
    if (node.setup.W.length) p.AW = node.setup.W.map(pointToSgf);
    if (node.setup.E.length) p.AE = node.setup.E.map(pointToSgf);
  }
  if (node.name) p.N = [node.name];
  if (node.comment) p.C = [node.comment];
  for (const kind of MARK_KINDS) {
    const pts = node.markers.filter((m) => m.kind === kind && m.point.x < size.w && m.point.y < size.h);
    if (pts.length) p[kind] = pts.map((m) => pointToSgf(m.point));
  }
  const lbs = node.markers.filter((m) => m.kind === 'LB');
  if (lbs.length) p.LB = lbs.map((m) => `${pointToSgf(m.point)}:${m.label ?? ''}`);
  for (const [k, v] of Object.entries(node.extra)) p[k] = v;
  return p;
}

function toRaw(root: GameNode, info: GameInfo): RawNode {
  const rootProps: Record<string, string[]> = {
    GM: ['1'], FF: ['4'], CA: ['UTF-8'], AP: ['dsh-go:0.1'],
    SZ: [info.size.w === info.size.h ? String(info.size.w) : `${info.size.w}:${info.size.h}`],
    KM: [String(info.komi)],
  };
  if (info.handicap > 0) rootProps.HA = [String(info.handicap)];
  const exportRules = (info.ruleResolution?.displayRule === 'korean' && info.rules.trim().toLowerCase() === 'japanese')
    ? (info.ruleResolution.rawRules || 'Korean')
    : info.rules;
  const text: [string, string][] = [['RU', exportRules], ['PB', info.playerBlack], ['BR', info.rankBlack],
    ['PW', info.playerWhite], ['WR', info.rankWhite], ['DT', info.date], ['EV', info.event], ['GN', info.name], ['RE', info.result]];
  for (const [k, v] of text) if (v) rootProps[k] = [v];
  Object.assign(rootProps, info.extra, nodeProps(root, info));

  const rawRoot: RawNode = { props: rootProps, children: [] };
  const stack: [GameNode, RawNode][] = [[root, rawRoot]];
  while (stack.length) {
    const [g, r] = stack.pop()!;
    for (const c of g.children) {
      const rc: RawNode = { props: nodeProps(c, info), children: [] };
      r.children.push(rc);
      stack.push([c, rc]);
    }
  }
  return rawRoot;
}

export function treeToSgf(root: GameNode, info: GameInfo): string {
  return serializeRaw(toRaw(root, info));
}

export { propsToString };

/**
 * 导入期完整合法性校验。
 * - strict：遇到第一处非法着法立即抛出 SgfIllegalMoveError（调用方在改动 Game 状态之前调用）；
 * - lenient：保留原始节点，标记非法节点与其后代为 untrusted，返回全部非法着法记录。
 *
 * 规则：坐标非法 / 轮次错误 / 占位 / 劫 / 自杀都算非法；不得把非法着法替换成 pass，
 * 也不得让后代在错误的棋盘状态上继续“正常”重建（这些节点会被标记为不可信）。
 */
export function validateSgfTree(parsed: ParsedGame, mode: SgfLoadMode = 'lenient'): InvalidMoveRecord[] {
  const invalid: InvalidMoveRecord[] = [];
  let rootPos = emptyPosition(parsed.info.size, parsed.info.handicap >= 2 ? 'W' : 'B');
  if (parsed.root.setup) rootPos = applySetup(rootPos, parsed.root.setup);
  if (parsed.root.playerToMove && parsed.root.playerToMove !== rootPos.next) {
    rootPos = { ...rootPos, next: parsed.root.playerToMove };
  }

  const makeRecord = (
    node: GameNode, moveNumber: number, color: Color,
    reason: SgfIllegalReason, message: string, raw?: string,
  ): InvalidMoveRecord => {
    const record: InvalidMoveRecord = { nodeId: node.id, moveNumber, color, reason, message };
    if (raw !== undefined) record.raw = raw;
    return record;
  };

  const fail = (record: InvalidMoveRecord): never => { throw new SgfIllegalMoveError(record); };

  const visit = (node: GameNode, pos: Position, parentUntrusted?: string): void => {
    for (const child of node.children) {
      if (parentUntrusted !== undefined) {
        child.untrustedReason = parentUntrusted;
        visit(child, pos, parentUntrusted);
        continue;
      }

      let next = pos;
      if (child.setup) next = applySetup(next, child.setup);
      if (child.playerToMove && child.playerToMove !== next.next) next = { ...next, next: child.playerToMove };

      if (child.invalidMove) {
        const record = makeRecord(child, next.moveNumber + 1, child.invalidMove.color, 'invalid-coordinate', child.invalidMove.message, child.invalidMove.raw);
        if (mode === 'strict') fail(record);
        invalid.push(record);
        child.untrustedReason = `非法着法：${record.message}`;
        visit(child, next, child.untrustedReason);
        continue;
      }

      if (!child.move) { visit(child, next); continue; }

      if (child.move.color !== next.next) {
        const record = makeRecord(child, next.moveNumber + 1, child.move.color, 'wrong-turn', `轮到 ${next.next} 走，SGF 记为 ${child.move.color}`);
        if (mode === 'strict') fail(record);
        invalid.push(record);
        child.untrustedReason = `非法着法：${record.message}`;
        visit(child, next, child.untrustedReason);
        continue;
      }

      const result = playMove(next, child.move);
      if (!result.ok) {
        const record = makeRecord(child, next.moveNumber + 1, child.move.color, result.reason, playFailureMessage(result.reason));
        if (mode === 'strict') fail(record);
        invalid.push(record);
        child.untrustedReason = `非法着法：${record.message}`;
        visit(child, next, child.untrustedReason);
        continue;
      }
      visit(child, result.pos);
    }
  };

  if (parsed.root.invalidMove) {
    const record = makeRecord(parsed.root, 1, parsed.root.invalidMove.color, 'invalid-coordinate', parsed.root.invalidMove.message, parsed.root.invalidMove.raw);
    if (mode === 'strict') fail(record);
    invalid.push(record);
    parsed.root.untrustedReason = `非法着法：${record.message}`;
    visit(parsed.root, rootPos, parsed.root.untrustedReason);
    return invalid;
  }

  visit(parsed.root, rootPos);
  return invalid;
}
