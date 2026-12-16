import {
  GameNode, parseSgf, treeToSgf, SgfUntrustedPositionError, validateSgfTree,
  type InvalidMoveRecord, type ParsedGame, type SgfLoadOptions,
} from './game-tree';
import { EvalCache } from './eval-cache';
import {
  applySetup, emptyPosition, handicapPoints, playMove, positionGrid, positionStones,
  type PlayFailure, type Position,
} from './rules';
import type {
  BoardSize, Color, Evaluation, GameInfo, Marker, Move, MovePoint, Point, PositionSpec, SetupStones, Stone,
} from './types';
import { defaultInfo, samePoint } from './types';

export interface TreeNodeView {
  id: string;
  move: Move | null;
  moveNumber: number;
  /** 分支名（SGF N），可空 */
  name?: string;
  hasComment: boolean;
  /** 该节点自身是非法着法（SGF 原样保留，不当作 pass） */
  invalid: boolean;
  /** 该节点或祖先不可信时，空字符串以外的原因；禁止用于分析 */
  untrustedReason?: string;
  children: TreeNodeView[];
}

export interface LineEntry {
  evaluationRev?: number;
  id: string;
  move: Move | null;
  moveNumber: number;
  evaluation: Evaluation | undefined;
  invalid: boolean;
  untrustedReason?: string;
}

/** 给 UI 的响应式只读快照；version 不变则对象引用不变（可直接用于 useSyncExternalStore） */
export interface GameSnapshot {
  version: number;
  info: GameInfo;
  size: BoardSize;
  /** board[y][x] */
  board: Stone[][];
  /** 该点棋子的手序号（0 = 摆放子） */
  moveOrder: number[][];
  lastMove: Move | null;
  moveNumber: number;
  nextPlayer: Color;
  captures: { B: number; W: number };
  koPoint: Point | null;
  currentId: string;
  /** root → current */
  path: string[];
  /** 当前所在“主线”：root → current → 沿首个子节点走到底。曲线图用它 */
  line: LineEntry[];
  tree: TreeNodeView;
  comment: string;
  markers: Marker[];
  variations: { id: string; move: Move | null; name?: string }[];
  evaluation: Evaluation | undefined;
  /** 导入时发现的所有非法着法（宽容模式；严格模式导入会直接抛错） */
  invalidMoves: InvalidMoveRecord[];
  /** 当前节点所在分支是否全部可信（含非法着法的分支为 false，不能分析） */
  trusted: boolean;
}

export type PlayOutcome =
  | { ok: true; node: GameNode; created: boolean }
  | { ok: false; reason: PlayFailure };

export type BranchFailure = PlayFailure | 'no-such-node' | 'empty';
export type BranchOutcome =
  | { ok: true; nodes: GameNode[]; reused: number; first: GameNode; last: GameNode }
  | { ok: false; index: number; reason: BranchFailure };

const sameMove = (a: Move | null, b: Move): boolean => !!a && a.color === b.color && samePoint(a.point, b.point);

interface NavigationRecord {
  readonly fence?: number;
  readonly before?: number;
  readonly proof?: string;
  readonly requestId: string;
  readonly binding: string;
  readonly bootId: string;
  readonly docEpoch: number;
  readonly treeRev: number;
  readonly nodeId: string;
  readonly rev: number;
  readonly ok: true;
  readonly status: 'COMMITTED';
}
type Notice = { serial: number; waiting: Set<() => void>; delivering: boolean };

export class Game {
  /** 每手 KataGo 评估缓存（引擎无关的 Evaluation） */
  readonly evalCache = new EvalCache();
  warnings: string[] = [];
  private _invalidMoves: InvalidMoveRecord[] = [];

  private _info: GameInfo;
  /** 导入时 SGF 自带的棋局信息（贴目/规则），供 UI 对比“棋谱原始值 vs 当前生效值” */
  private _sourceInfo: GameInfo;
  private _root: GameNode;
  // Only navigation uses the atomic publication path. Other edits retain their
  // existing current/version updates. Both read the same private root.
  #cursor: { current: GameNode; version: number; fence: number; serial: number };
  private get _current(): GameNode { return this.#cursor.current; }
  private set _current(node: GameNode) { this.#cursor.current = node; }
  private get _version(): number { return this.#cursor.version; }
  private set _version(version: number) { this.#cursor.version = version; }
  #records = new Map<string, { serial: number; receipt: NavigationRecord }>();
  #notices = new Map<string, Notice>();
  private nodes = new Map<string, GameNode>();
  private positions = new Map<string, Position>();
  private idCounter: number;

  /** 分析配置版本：只在会影响分析结果的编辑后递增；普通导航与缓存更新不变 */
  private _analysisRevision = 0;
  private structureVersion = 0;
  private listeners = new Set<() => void>();
  private snap: GameSnapshot | null = null;
  private snapPosition?: Position;
  private snapStructure = -1;
  private treeView: { v: number; view: TreeNodeView } | null = null;

  private constructor(parsed: ParsedGame, options: SgfLoadOptions = {}) {
    const invalidMoves = validateSgfTree(parsed, options.mode ?? 'lenient');
    this._info = parsed.info;
    this._sourceInfo = { ...parsed.info, extra: { ...parsed.info.extra } };
    this._root = parsed.root;
    this.#cursor = { current: parsed.root, version: 0, fence: 0, serial: 0 };
    this.idCounter = parsed.nextId;
    this.warnings = parsed.warnings;
    const stack = [parsed.root];
    while (stack.length) { const n = stack.pop()!; this.nodes.set(n.id, n); stack.push(...n.children); }
    this.evalCache.subscribe((edit, put) => { if (!edit) this.bump(false, put); });
    this._invalidMoves = invalidMoves;
    if (invalidMoves.length) {
      this.warnings.push(...invalidMoves.map((m) => `第 ${m.moveNumber} 手 ${m.color} 非法（${m.message}），该分支不可信`));
    }
  }

  /** 新棋盘；handicap>=2 时自动摆放标准让子并由白先行 */
  static create(opts: { size?: BoardSize; komi?: number; handicap?: number; rules?: string } = {}): Game {
    const size = opts.size ?? { w: 19, h: 19 };
    const handicap = opts.handicap && opts.handicap >= 2 ? opts.handicap : 0;
    const info = defaultInfo({ size, handicap, rules: opts.rules ?? 'chinese', komi: opts.komi ?? (handicap ? 0 : (/^japanese$/i.test(opts.rules ?? 'chinese') ? 6.5 : 7.5)) });
    const root = new GameNode('n0');
    if (handicap) root.setup = { B: handicapPoints(size, handicap), W: [], E: [] };
    return new Game({ root, info, warnings: [], nextId: 1 });
  }

  static fromSgf(text: string, options: SgfLoadOptions = {}): Game {
    return new Game(parseSgf(text), options);
  }

  /**
   * 就地载入另一份 SGF：Game 对象身份不变，已订阅的 UI、教练工具、实时分析控制器都继续有效。
   * 解析失败会抛错且不改动当前状态。节点 id 在整个 Game 生命周期内不重复，
   * 因此载入前发出、之后才返回的旧分析结果不可能误写进新棋谱。
   */
  loadSgf(text: string, options: SgfLoadOptions = {}): void {
    const parsed = parseSgf(text, this.idCounter);
    const invalidMoves = validateSgfTree(parsed, options.mode ?? 'lenient');
    this._info = parsed.info;
    this._sourceInfo = { ...parsed.info, extra: { ...parsed.info.extra } };
    this._root = parsed.root;
    this._current = parsed.root;
    this.idCounter = parsed.nextId;
    this.warnings = [...parsed.warnings, ...invalidMoves.map((m) => `第 ${m.moveNumber} 手 ${m.color} 非法（${m.message}），该分支不可信`)];
    this._invalidMoves = invalidMoves;
    this.nodes.clear();
    const stack = [parsed.root];
    while (stack.length) { const n = stack.pop()!; this.nodes.set(n.id, n); stack.push(...n.children); }
    this.positions.clear();
    this.treeView = null;
    this.commitEdit();
  }

  /* ───────── 订阅 ───────── */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
  private commitEdit(removed?: string[]): void {
    this.evalCache.invalidateForEdit(removed, () => {
      this._analysisRevision++;
      this.bump(true);
    });
  }

  // Every mutation except a successful evaluation put closes the preceding interval.
  get navigationFence(): number { return this.#cursor.fence; }

  private bump(structural: boolean, put = false): void {
    this._version++;
    if (!put) this.#cursor.fence = this._version;
    if (structural) this.structureVersion++;
    for (const l of [...this.listeners]) l();
  }

  /* ───────── 基本访问 ───────── */
  get info(): GameInfo { return this._info; }
  /** 导入时 SGF 自带的棋局信息（之后 setInfo 不影响它）；用于 UI 显示原始贴目/规则 */
  get sourceInfo(): GameInfo { return { ...this._sourceInfo, extra: { ...this._sourceInfo.extra } }; }
  get root(): GameNode { return this._root; }
  get current(): GameNode { return this._current; }
  /** Generation of the immutable tree view, local to this Game. */
  get treeRevision(): number { return this.structureVersion; }
  get version(): number { return this._version; }
  /** 分析配置版本（整改手册任务 2）：用于丢弃过期分析结果 */
  get analysisRevision(): number { return this._analysisRevision; }
  /** 导入时发现的非法着法（只读副本） */
  get invalidMoves(): InvalidMoveRecord[] { return this._invalidMoves.map((m) => ({ ...m })); }
  getNode(id: string): GameNode | undefined { return this.nodes.get(id); }

  pathTo(node: GameNode): GameNode[] {
    const out: GameNode[] = [];
    for (let n: GameNode | null = node; n; n = n.parent) out.push(n);
    return out.reverse();
  }

  /** root → node → 沿首个子节点走到底 */
  lineThrough(node: GameNode = this._current): GameNode[] {
    const out = this.pathTo(node);
    for (let n = node.children[0]; n; n = n.children[0]) out.push(n);
    return out;
  }

  /** 中国规则 2002：禁止全局同形再现（board + next player）。 */
  private samePosition(a: Position, b: Position): boolean {
    if (a.next !== b.next || a.w !== b.w || a.h !== b.h) return false;
    for (let i = 0; i < a.cells.length; i++) if (a.cells[i] !== b.cells[i]) return false;
    return true;
  }

  private chineseSuperko(): boolean {
    return /^(?:cn|chinese)$/i.test(this._info.rules.trim());
  }

  private repeatedPosition(pos: Position): boolean {
    if (!this.chineseSuperko()) return false;
    return this.pathTo(this._current).some((n) => this.samePosition(this.positionAt(n), pos));
  }

  positionAt(node: GameNode): Position {
    const chain: GameNode[] = [];
    let base: Position | undefined;
    for (let n: GameNode | null = node; n; n = n.parent) {
      const c = this.positions.get(n.id);
      if (c) { base = c; break; }
      chain.push(n);
    }
    let pos = base;
    for (let k = chain.length - 1; k >= 0; k--) {
      pos = this.advance(pos, chain[k]!);
      this.positions.set(chain[k]!.id, pos);
    }
    return pos!;
  }

  private advance(prev: Position | undefined, nd: GameNode): Position {
    let p: Position;
    if (!prev) {
      p = emptyPosition(this._info.size, this._info.handicap >= 2 ? 'W' : 'B');
    } else p = prev;
    // 不可信分支：冻结在最后一个可信局面，绝不把非法着法当成 pass 继续推进
    if (nd.untrustedReason !== undefined) return p;
    if (nd.setup) p = applySetup(p, nd.setup);
    if (nd.playerToMove && nd.playerToMove !== p.next) p = { ...p, next: nd.playerToMove };
    if (nd.move) {
      const r = playMove(p, nd.move);
      if (r.ok) p = r.pos;
    }
    return p;
  }

  moveNumberOf(node: GameNode): number { return this.positionAt(node).moveNumber; }

  /* ───────── 导航 ───────── */
  navigationReceipt(key: string): NavigationRecord | undefined {
    const entry = this.#records.get(key);
    return entry && entry.serial <= this.#cursor.serial ? entry.receipt : undefined;
  }

  navigationPending(key: string) { return this.#notices.has(key); }

  // A pending notification pins its record even after consumer confirmation.
  retireNavigation(key: string, binding: string) {
    if (this.navigationPending(key) || this.navigationReceipt(key)?.binding !== binding) return false;
    return this.#records.delete(key);
  }

  get navigationUsage() {
    return { receipts: this.#records.size, pending: this.#notices.size };
  }

  // Prepare immutable values and listener intent without changing the game.
  private prepareNavigation(key: string, command: Omit<NavigationRecord, 'rev' | 'ok' | 'status' | 'treeRev'>) {
    const current = this.nodes.get(command.nodeId);
    if (!current || this.#records.has(key)) throw Error('Invalid navigation');
    const changed = current !== this._current;
    const version = this._version + Number(changed);
    const serial = this.#cursor.serial + 1;
    const receipt: NavigationRecord = Object.freeze({ ...command, treeRev: this.structureVersion,
      rev: version, ok: true, status: 'COMMITTED' });
    const waiting = new Set(changed ? this.listeners : []);
    return { cursor: { current, version, serial, fence: changed ? version : this.#cursor.fence }, entry: { serial, receipt },
      notice: { serial, waiting, delivering: false } };
  }

  commitNavigation(key: string, command: Omit<NavigationRecord, 'rev' | 'ok' | 'status' | 'treeRev'>,
    limits: { receipts: number; pending: number }): NavigationRecord | undefined {
    if (this.#records.size >= limits.receipts || this.#notices.size >= limits.pending) return;
    const { cursor, entry, notice } = this.prepareNavigation(key, command);
    // Stage serial-gated slots before publishing. No user code between staging
    // and publication. Allocation failure leaves neither a visible nor a reserved slot.
    try {
      this.#records.set(key, entry);
      if (notice.waiting.size) this.#notices.set(key, notice);
    } catch (error) {
      this.#records.delete(key);
      this.#notices.delete(key);
      throw error;
    }
    this.#cursor = cursor; // Linearization point for node, version, receipt and notice.
    this.deliverNavigation(key);
    return entry.receipt;
  }

  // Game subscriptions invalidate the view, not replay old moves. Only retry
  // failed invalidations. Never restore the cursor captured by an old command.
  private deliverNavigation(key: string): void {
    const intent = this.#notices.get(key);
    if (!intent || intent.serial > this.#cursor.serial || intent.delivering) return;
    intent.delivering = true;
    try {
      for (const listener of intent.waiting) {
        try {
          if (this.listeners.has(listener)) listener();
          intent.waiting.delete(listener);
        } catch { /* retain this listener for an explicit retry */ }
      }
      if (!intent.waiting.size) this.#notices.delete(key);
    } finally { intent.delivering = false; }
  }

  retryNavigationNotifications(): void {
    for (const key of [...this.#notices.keys()]) this.deliverNavigation(key);
  }

  selectNode(id: string): boolean {
    const n = this.nodes.get(id);
    if (!n) return false;
    if (n !== this._current) { this._current = n; this.bump(false); }
    return true;
  }
  goToStart(): void { this.selectNode(this._root.id); }
  goToEnd(): void { const l = this.lineThrough(); this.selectNode(l[l.length - 1]!.id); }
  next(variation = 0): boolean { const c = this._current.children[variation]; return c ? this.selectNode(c.id) : false; }
  prev(): boolean { return this._current.parent ? this.selectNode(this._current.parent.id) : false; }

  /** 跳到当前主线上的第 n 手（0 = 开局；超出则到末尾） */
  goToMove(n: number): GameNode {
    const line = this.lineThrough();
    let target = line[line.length - 1]!;
    if (n <= 0) target = line[0]!;
    else for (const node of line) if (this.moveNumberOf(node) >= n) { target = node; break; }
    this.selectNode(target.id);
    return target;
  }

  /* ───────── 编辑 ───────── */
  private attach(parent: GameNode, init: Partial<Pick<GameNode, 'move' | 'comment' | 'name'>>): GameNode {
    const node = new GameNode(`n${this.idCounter++}`);
    node.move = init.move ?? null; node.comment = init.comment ?? ''; node.name = init.name ?? '';
    node.parent = parent; parent.children.push(node);
    this.nodes.set(node.id, node);
    return node;
  }

  /** 在当前节点落子：已有同样的子节点则直接进入；否则校验规则后创建新分支 */
  play(point: MovePoint, color?: Color): PlayOutcome {
    const pos = this.positionAt(this._current);
    const move: Move = { color: color ?? pos.next, point };
    const existing = this._current.children.find((c) => sameMove(c.move, move));
    if (existing) { this.selectNode(existing.id); return { ok: true, node: existing, created: false }; }
    const r = playMove(pos, move);
    if (!r.ok) return r;
    if (move.point && this.repeatedPosition(r.pos)) return { ok: false, reason: 'superko' };
    const node = this.attach(this._current, { move });
    this.positions.set(node.id, r.pos);
    this._current = node;
    this._analysisRevision++;
    this.bump(true);
    return { ok: true, node, created: true };
  }

  /**
   * 原子地把一串着法写成从 fromId 出发的新分支（前缀相同的着法复用已有节点）。
   * 任何一手非法则整体不生效，并返回出错的下标。
   */
  addBranch(fromId: string, moves: Move[], opts: { comment?: string; name?: string; select?: boolean } = {}): BranchOutcome {
    const from = this.nodes.get(fromId);
    if (!from) return { ok: false, index: -1, reason: 'no-such-node' };
    if (!moves.length) return { ok: false, index: 0, reason: 'empty' };

    let pos = this.positionAt(from);
    let cursor: GameNode | undefined = from;
    const plan: { move: Move; pos: Position; existing?: GameNode }[] = [];
    const seen = new Set(this.pathTo(from).map((n) => `${this.positionAt(n).next}:${this.positionAt(n).cells.join('')}`));
    for (let i = 0; i < moves.length; i++) {
      const move = moves[i]!;
      const existing: GameNode | undefined = cursor?.children.find((c) => sameMove(c.move, move));
      if (existing) {
        pos = this.positionAt(existing);
        plan.push({ move, pos, existing });
        seen.add(`${pos.next}:${pos.cells.join('')}`);
        cursor = existing;
        continue;
      }
      cursor = undefined;
      const r = playMove(pos, move);
      if (!r.ok) return { ok: false, index: i, reason: r.reason };
      pos = r.pos;
      const key = `${pos.next}:${pos.cells.join('')}`;
      if (move.point && this.chineseSuperko() && seen.has(key)) return { ok: false, index: i, reason: 'superko' };
      seen.add(key);
      plan.push({ move, pos });
    }

    const nodes: GameNode[] = [];
    let parent = from, reused = 0, annotated = false;
    for (const step of plan) {
      if (step.existing) { parent = step.existing; reused++; nodes.push(parent); continue; }
      const node = this.attach(parent, { move: step.move });
      if (!annotated) { node.comment = opts.comment ?? ''; node.name = opts.name ?? ''; annotated = true; }
      this.positions.set(node.id, step.pos);
      parent = node; nodes.push(node);
    }
    if (opts.select !== false) this._current = parent;
    if (nodes.length > reused) this._analysisRevision++;
    this.bump(true);
    return { ok: true, nodes, reused, first: nodes[0]!, last: parent };
  }

  deleteNode(id: string): boolean {
    const n = this.nodes.get(id);
    if (!n || !n.parent) return false;
    const removed: GameNode[] = [];
    const stack = [n];
    while (stack.length) { const x = stack.pop()!; removed.push(x); stack.push(...x.children); }
    const removedIds = new Set(removed.map((x) => x.id));
    if (removedIds.has(this._current.id)) this._current = n.parent;
    n.parent.children = n.parent.children.filter((c) => c !== n);
    for (const x of removed) { this.nodes.delete(x.id); this.positions.delete(x.id); }
    this.commitEdit([...removedIds]);
    return true;
  }

  /** 把该节点所在分支提升为其父节点的第一变化（主线） */
  promoteVariation(id: string): boolean {
    const n = this.nodes.get(id);
    const p = n?.parent;
    if (!n || !p || p.children[0] === n) return false;
    p.children = [n, ...p.children.filter((c) => c !== n)];
    this.bump(true);
    return true;
  }

  /** 重命名分支节点（SGF N 属性）；名称会随 SGF 往返保存。 */
  setName(id: string, name: string): void {
    const n = this.nodes.get(id);
    if (n) { n.name = name; this.bump(true); }
  }

  setComment(id: string, text: string): void {
    const n = this.nodes.get(id);
    if (n) { n.comment = text; this.bump(true); }
  }
  setMarkers(id: string, markers: Marker[]): void {
    const n = this.nodes.get(id);
    if (n) { n.markers = markers; this.bump(false); }
  }
  setSetup(id: string, setup: SetupStones | null): void {
    const n = this.nodes.get(id);
    if (!n) return;
    n.setup = setup;
    this.positions.clear();
    this.commitEdit();
  }
  /** 修改贴目/规则/棋手信息。贴目或规则变化会清空评估缓存（旧评估已不适用）。 */
  setInfo(patch: Partial<Omit<GameInfo, 'size'>>): void {
    const rulesChanged = (patch.komi !== undefined && patch.komi !== this._info.komi) ||
      (patch.rules !== undefined && patch.rules !== this._info.rules);
    const nextInfo: GameInfo = { ...this._info, ...patch };
    if (patch.ruleResolution === undefined && this._info.ruleResolution) {
      let nextResolution = { ...this._info.ruleResolution };
      if (patch.rules !== undefined && patch.rules !== this._info.rules) {
        const lower = patch.rules.trim().toLowerCase();
        const displayRule = lower === 'japanese' ? 'japanese' : lower === 'tromp-taylor' ? 'tromp-taylor' : 'chinese';
        nextResolution = { ...nextResolution, source: 'ru', displayRule };
        delete nextResolution.rawRules;
      }
      if (patch.komi !== undefined && nextResolution.handicapKind === 'sen' && patch.komi !== 0) {
        nextResolution.handicapKind = 'none';
      }
      nextInfo.ruleResolution = nextResolution;
    }
    this._info = nextInfo;
    if (rulesChanged) this.commitEdit();
    else this.bump(true);
  }

  toSgf(): string { return treeToSgf(this._root, this._info); }

  /* ───────── 给引擎的局面描述 ───────── */
  /** 以 node 为终点导出局面：起点取路径上最后一个含摆子/PL 的节点（通常是根）。 */
  exportPosition(node: GameNode = this._current): PositionSpec {
    const path = this.pathTo(node);
    const untrusted = path.find((n) => n.untrustedReason !== undefined);
    if (untrusted) throw new SgfUntrustedPositionError(untrusted.id, untrusted.untrustedReason as string);
    let start = 0;
    for (let i = path.length - 1; i > 0; i--) if (path[i]!.setup || path[i]!.playerToMove) { start = i; break; }
    const startPos = this.positionAt(path[start]!);
    const moves: Move[] = [];
    const nodeIds = [path[start]!.id];
    for (let i = start + 1; i < path.length; i++) {
      const mv = path[i]!.move;
      if (mv) { moves.push(mv); nodeIds.push(path[i]!.id); }
    }
    return {
      size: this._info.size, komi: this._info.komi, rules: this._info.rules,
      initialStones: positionStones(startPos), initialPlayer: startPos.next, moves, nodeIds,
    };
  }

  /** 整条当前主线（用于整盘复盘） */
  exportLine(): PositionSpec {
    const line = this.lineThrough();
    return this.exportPosition(line[line.length - 1]!);
  }

  /* ───────── 快照 ───────── */
  getSnapshot(): GameSnapshot {
    if (this.snap && this.snap.version === this._version) return this.snap;
    const pos = this.positionAt(this._current);
    // Share immutable projections only within a single structural generation.
    const previous = this.snapStructure === this.structureVersion ? this.snap : null;
    const samePosition = previous && pos === this.snapPosition ? previous : null;
    const moveOrder: number[][] = samePosition?.moveOrder ?? [];
    if (!samePosition) for (let y = 0; y < pos.h; y++) {
      const row: number[] = [];
      for (let x = 0; x < pos.w; x++) row.push(pos.order[y * pos.w + x]!);
      moveOrder.push(row);
    }
    const koPoint = pos.ko >= 0 ? { x: pos.ko % pos.w, y: (pos.ko / pos.w) | 0 } : null;
    this.snap = {
      version: this._version,
      info: this._info,
      size: this._info.size,
      board: samePosition?.board ?? positionGrid(pos),
      moveOrder,
      lastMove: pos.last,
      moveNumber: pos.moveNumber,
      nextPlayer: pos.next,
      captures: { ...pos.captures },
      koPoint,
      currentId: this._current.id,
      path: this.pathTo(this._current).map((n) => n.id),
      line: this.lineThrough().map((n, i) => {
        const prev = previous?.line[i];
        const evaluation = this.evalCache.get(n.id);
        const evaluationRev = evaluation ? this.evalCache.revisionOf(n.id) : undefined;
        if (prev?.id === n.id && prev.evaluation === evaluation && prev.evaluationRev === evaluationRev) return prev;
        return {
          id: n.id, move: n.move, moveNumber: this.moveNumberOf(n), evaluation,
          ...(evaluation ? { evaluationRev } : {}),
          invalid: this.hasInvalidMove(n),
          ...(n.untrustedReason !== undefined ? { untrustedReason: n.untrustedReason } : {}),
        };
      }),
      tree: this.buildTreeView(),
      comment: this._current.comment,
      markers: this._current.markers,
      variations: this._current.children.map((c) => ({
        id: c.id, move: c.move, ...(c.name ? { name: c.name } : {}),
      })),
      evaluation: this.evalCache.get(this._current.id),
      invalidMoves: this._invalidMoves.map((m) => ({ ...m })),
      trusted: this.pathTo(this._current).every((n) => n.untrustedReason === undefined),
    };
    this.snapPosition = pos;
    this.snapStructure = this.structureVersion;
    return this.snap;
  }

  private hasInvalidMove(node: GameNode): boolean {
    return node.invalidMove !== undefined || this._invalidMoves.some((m) => m.nodeId === node.id);
  }

  private buildTreeView(): TreeNodeView {
    if (this.treeView && this.treeView.v === this.structureVersion) return this.treeView.view;
    const make = (n: GameNode): TreeNodeView => ({
      id: n.id, move: n.move, moveNumber: this.moveNumberOf(n), hasComment: n.comment !== '',
      ...(n.name ? { name: n.name } : {}),
      invalid: this.hasInvalidMove(n),
      ...(n.untrustedReason !== undefined ? { untrustedReason: n.untrustedReason } : {}),
      children: [],
    });
    const rootView = make(this._root);
    const stack: [GameNode, TreeNodeView][] = [[this._root, rootView]];
    while (stack.length) {
      const [n, v] = stack.pop()!;
      for (const c of n.children) { const cv = make(c); v.children.push(cv); stack.push([c, cv]); }
    }
    this.treeView = { v: this.structureVersion, view: rootView };
    return rootView;
  }
}

