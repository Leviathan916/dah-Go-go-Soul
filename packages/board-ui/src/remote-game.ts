/**
 * 远端棋局代理（整改手册任务 9，前端侧）。
 *
 * 只持有服务端下发的快照缓存，不直接访问 Node 环境、引擎或 SGF 解析器；
 * 所有动作都通过 RPC 发给宿主，宿主是唯一的权威状态所有者。
 * 事件 `snapshot` 到达后更新缓存并通知订阅者。
 */
import type { Color, GameInfo, GameSnapshot, Point } from '@gosoul/core';

export interface RemoteRpcEvent {
  seq: number;
  type: string;
  payload: unknown;
  analysisRevision: number;
}

export interface RemoteRpc {
  call<T>(type: string, payload?: unknown): Promise<T>;
  subscribe(listener: (event: RemoteRpcEvent) => void): () => void;
}

export interface RemoteSnapshotStamp { bootId: string; docEpoch: number; rev: number; treeRev?: number }

export interface RemoteGameOptions {
  onError?: (error: unknown) => void;
  /** Optional page-owned reliable command path. undefined explicitly selects the legacy path. */
  reliableNavigate?: (game: RemoteGame, nodeId: string) => Promise<boolean | undefined>;
}

interface StateReply {
  snapshot: GameSnapshot;
  analysisRevision?: number;
  sourceInfo?: GameInfo;
  stamp?: RemoteSnapshotStamp;
}

function complete(s?: GameSnapshot): s is GameSnapshot {
  if (!s?.tree || !s.path?.length || !s.line?.length || s.currentId !== s.path.at(-1)) return false;
  let n = s.tree;
  for (let i = 0; i < s.line.length; i++) {
    const id = s.line[i].id;
    if (i) {
      const child = n.children?.find(x => x.id === id);
      if (!child) return false;
      n = child;
    }
    if (n.id !== id || (i < s.path.length && s.path[i] !== id)) return false;
  }
  return s.path.length <= s.line.length && s.line[s.path.length - 1].moveNumber === s.moveNumber;
}

export class RemoteGame {
  private disposed = false;
  private refreshing?: Promise<StateReply>;
  private snapshotState: GameSnapshot;
  private revisionState = 0;
  private navSeq = 0;
  private sourceInfoState: GameInfo | undefined;
  private stampState: RemoteSnapshotStamp | undefined;
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribe: () => void;

  private constructor(
    snapshot: GameSnapshot,
    revision: number,
    private readonly rpc: RemoteRpc,
    private readonly options: RemoteGameOptions = {},
    stamp?: RemoteSnapshotStamp,
  ) {
    this.snapshotState = snapshot;
    this.revisionState = revision;
    this.stampState = stamp;
    this.unsubscribe = rpc.subscribe((event) => {
      if (event.type !== 'snapshot') return;
      const payload = event.payload as { snapshot?: GameSnapshot; analysisRevision?: number; stamp?: RemoteSnapshotStamp } | undefined;
      if (payload && !this.adoptSnapshot(payload) && this.accepts(payload.stamp) && !this.disposed) {
        void this.refresh().then(p => this.adoptSnapshot(p)).catch(e => this.options.onError?.(e));
      }
    });
  }

  /** A new connection establishes bootId. Within it, document and revision only advance. */
  private accepts(stamp?: RemoteSnapshotStamp): boolean {
    const current = this.stampState;
    if (!current) return true;
    if (!stamp || stamp.bootId !== current.bootId) return false;
    return stamp.docEpoch > current.docEpoch ||
      (stamp.docEpoch === current.docEpoch && stamp.rev > current.rev);
  }

  private navigation(nodeId: string) {
    const stamp = this.stampState;
    return stamp ? { nodeId, bootId: stamp.bootId, docEpoch: stamp.docEpoch } : { nodeId };
  }

  invalidateNavigation(): void { this.navSeq++; }

  get stamp(): RemoteSnapshotStamp | undefined { return this.stampState; }

  /** 连接宿主并拉取完整状态（断线重连也走这里）。 */
  static async connect(rpc: RemoteRpc, options: RemoteGameOptions = {}): Promise<RemoteGame> {
    let sync = await rpc.call<StateReply>('sync', { sinceSeq: 0 });
    if (!complete(sync.snapshot)) sync = await rpc.call<StateReply>('sync', { sinceSeq: 0 });
    if (!complete(sync.snapshot)) throw Error('棋谱树不完整');
    const game = new RemoteGame(sync.snapshot, sync.analysisRevision ?? 0, rpc, options, sync.stamp);
    if (sync.sourceInfo) game.sourceInfoState = sync.sourceInfo;
    return game;
  }

  /** Only the transport handshake may establish a different boot. */
  resync(p: StateReply): void {
    if (this.disposed || !complete(p.snapshot) || (this.stampState && !p.stamp)) throw Error('无效同步');
    const prev = this.stampState;
    if (prev && p.stamp?.bootId === prev.bootId &&
        (p.stamp.docEpoch < prev.docEpoch || (p.stamp.docEpoch === prev.docEpoch && p.stamp.rev < prev.rev))) {
      throw Error('过期同步');
    }
    this.invalidateNavigation();
    this.snapshotState = p.snapshot;
    this.sourceInfoState = p.sourceInfo;
    this.stampState = p.stamp;
    this.revisionState = p.analysisRevision ?? 0;
    this.notify();
  }

  private refresh(): Promise<StateReply> {
    return this.refreshing ??= this.rpc.call<StateReply>('snapshot')
      .finally(() => { this.refreshing = undefined; });
  }

  get info(): GameInfo { return this.snapshotState.info; }
  get analysisRevision(): number { return this.revisionState; }
  get sourceInfo(): GameInfo | undefined { return this.sourceInfoState; }
  get root(): { id: string } { return { id: this.snapshotState.path[0] ?? this.snapshotState.currentId }; }
  get current(): { id: string; children: Array<{ id: string; move: GameSnapshot['variations'][number]['move'] }> } {
    return {
      id: this.snapshotState.currentId,
      children: this.snapshotState.variations.map((v) => ({ id: v.id, move: v.move })),
    };
  }

  getSnapshot(): GameSnapshot { return this.snapshotState; }

  eventTreeBase() {
    const base = this.stampState;
    const { tree, version } = this.snapshotState;
    if (this.disposed || !tree || !base?.bootId || base.rev !== version ||
        !Number.isSafeInteger(base.docEpoch) || base.treeRev === undefined ||
        !Number.isSafeInteger(base.treeRev)) return undefined;
    return {
      bootId: base.bootId, docEpoch: base.docEpoch, treeRev: base.treeRev,
      expand(value: unknown) {
        const { treeRef, ...p } = value as StateReply & { treeRef: number };
        const stamp = p.stamp;
        if (treeRef !== 1 || stamp?.bootId !== base.bootId || stamp.docEpoch !== base.docEpoch ||
            stamp.treeRev !== base.treeRev || !Number.isSafeInteger(stamp.rev) ||
            stamp.rev !== p.snapshot?.version) return undefined;
        const snapshot = { ...p.snapshot, tree };
        return complete(snapshot) ? { ...p, snapshot } : undefined;
      },
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  selectNode(nodeId: string): boolean {
    this.fire('navigate', { nodeId });
    return true;
  }

  /** Events and completed RPCs use the same monotonic fence. */
  adoptSnapshot(payload: { snapshot?: GameSnapshot; analysisRevision?: number; stamp?: RemoteSnapshotStamp }): boolean {
    if (this.disposed || !this.accepts(payload.stamp) || !complete(payload?.snapshot)) return false;
    if (payload.stamp && payload.stamp.docEpoch !== this.stampState?.docEpoch) {
      this.invalidateNavigation();
      this.sourceInfoState = undefined;
    }
    this.snapshotState = payload.snapshot;
    if (typeof payload.analysisRevision === 'number') this.revisionState = payload.analysisRevision;
    if (payload.stamp) this.stampState = payload.stamp;
    this.notify();
    return true;
  }

  /**
   * 导航并采用宿主返回的快照。
   * selectNode 是 fire-and-forget：快照事件若因版本栅栏/乱序被丢弃，界面会停在旧手数。
   * 这里用 navigate 的权威响应直接落快照，保证棋盘和手数同步。
   */
  async navigateTo(nodeId: string): Promise<boolean> {
    const seq = ++this.navSeq;
    try {
      if (this.disposed) return false;
      if (this.options.reliableNavigate) {
        const result = await this.options.reliableNavigate(this, nodeId);
        if (result !== undefined) return result;
        if (seq !== this.navSeq || this.disposed) return false;
      }
      // Retain the exact tree advertised by this request, even if events arrive first.
      const base = this.stampState;
      const tree = this.snapshotState.tree;
      const payload = await this.rpc.call<{
        snapshot?: GameSnapshot;
        snapshotWithoutTree?: Omit<GameSnapshot, 'tree'>;
        analysisRevision?: number;
        stamp?: RemoteSnapshotStamp;
      }>('navigate', { ...this.navigation(nodeId),
        ...(base?.treeRev !== undefined ? { knownTreeRev: base.treeRev } : {}) });
      if (seq !== this.navSeq) return false;
      if (payload?.snapshotWithoutTree && tree && base?.treeRev !== undefined &&
          payload.stamp?.bootId === base.bootId && payload.stamp.docEpoch === base.docEpoch &&
          payload.stamp.treeRev === base.treeRev) {
        const snapshot = { ...payload.snapshotWithoutTree, tree };
        if (snapshot.currentId === nodeId && complete(snapshot) && payload.stamp.rev === snapshot.version)
          return this.finishNavigation({ ...payload, snapshot }, nodeId);
      }
      if (payload.snapshot?.currentId === nodeId && complete(payload.snapshot))
        return this.finishNavigation({ ...payload, snapshot: payload.snapshot }, nodeId);
      // Recovery reads the authoritative result. Never replay the mutation.
      const current = await this.refresh();
      if (seq !== this.navSeq || !complete(current.snapshot)) return false;
      const ok = this.finishNavigation(current, nodeId);
      return ok && this.current.id === nodeId && base?.docEpoch === current.stamp?.docEpoch;
    } catch (error) {
      this.options.onError?.(error);
      return false;
    }
  }

  private finishNavigation(payload: { snapshot: GameSnapshot; stamp?: RemoteSnapshotStamp; analysisRevision?: number }, nodeId: string): boolean {
    if (this.adoptSnapshot(payload)) return true;
    // An equal-version event may have reached the client before its response.
    const at = this.stampState;
    return !!at && at.bootId === payload.stamp?.bootId && at.docEpoch === payload.stamp.docEpoch &&
      at.rev === payload.stamp.rev && this.current.id === nodeId;
  }

  next(variation = 0): boolean {
    const child = this.snapshotState.variations[variation];
    if (!child) return false;
    this.fire('navigate', { nodeId: child.id });
    return true;
  }

  prev(): boolean {
    const path = this.snapshotState.path;
    const parent = path.length >= 2 ? path[path.length - 2] : undefined;
    if (!parent) return false;
    this.fire('navigate', { nodeId: parent });
    return true;
  }

  goToStart(): void {
    const first = this.snapshotState.path[0];
    if (first) this.fire('navigate', { nodeId: first });
  }

  goToEnd(): void {
    const last = this.snapshotState.line[this.snapshotState.line.length - 1];
    if (last) this.fire('navigate', { nodeId: last.id });
  }

  /** 乐观返回；实际落子由宿主校验，失败经 onError 通知，随后以宿主快照为准。 */
  play(point: Point | null, color?: Color): { ok: true; created: true; node: { id: string } } {
    this.fire('play', color === undefined ? { point } : { point, color });
    return { ok: true, created: true, node: { id: this.snapshotState.currentId } };
  }

  /** 贴目/规则改动由宿主权威执行；快照会随事件回来 */
  setInfo(patch: { komi?: number; rules?: string }): void {
    this.fire('setInfo', patch);
  }

  setName(nodeId: string, name: string): boolean {
    this.fire('setName', { nodeId, name });
    return true;
  }

  deleteNode(nodeId: string): boolean {
    this.fire('deleteNode', { nodeId });
    return true;
  }

  toSgf(): string { return ''; }

  dispose(): void {
    this.disposed = true;
    this.invalidateNavigation();
    this.unsubscribe();
    this.listeners.clear();
  }

  private fire(type: string, payload: unknown): void {
    if (type === 'navigate') {
      if (this.options.reliableNavigate) { void this.navigateTo((payload as { nodeId: string }).nodeId); return; }
      payload = this.navigation((payload as { nodeId: string }).nodeId);
    }
    void this.rpc.call(type, payload).catch((error) => this.options.onError?.(error));
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      try { listener(); } catch { /* ignore renderer errors */ }
    }
  }
}
