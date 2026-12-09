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

export interface RemoteSnapshotStamp { bootId: string; docEpoch: number; rev: number }

export interface RemoteGameOptions {
  onError?: (error: unknown) => void;
}

export class RemoteGame {
  private snapshotState: GameSnapshot;
  private revisionState = 0;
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
      if (!payload?.snapshot || !this.accepts(payload.snapshot, payload.stamp)) return;
      this.snapshotState = payload.snapshot;
      if (typeof payload.analysisRevision === 'number') this.revisionState = payload.analysisRevision;
      if (payload.stamp) this.stampState = payload.stamp;
      this.notify();
    });
  }

  /** 版本栅栏：旧 sync、乱序事件、重复 rev 一律丢弃。 */
  private accepts(snapshot: GameSnapshot, stamp?: RemoteSnapshotStamp): boolean {
    if (!stamp || !this.stampState) return true;
    if (stamp.bootId !== this.stampState.bootId) return true;
    if (stamp.docEpoch > this.stampState.docEpoch) return true;
    if (stamp.docEpoch === this.stampState.docEpoch && stamp.rev > this.stampState.rev) return true;
    return false;
  }

  get stamp(): RemoteSnapshotStamp | undefined { return this.stampState; }

  /** 连接宿主并拉取完整状态（断线重连也走这里）。 */
  static async connect(rpc: RemoteRpc, options: RemoteGameOptions = {}): Promise<RemoteGame> {
    const sync = await rpc.call<{ snapshot: GameSnapshot; analysisRevision?: number; sourceInfo?: GameInfo; stamp?: RemoteSnapshotStamp }>('sync', { sinceSeq: 0 });
    const game = new RemoteGame(sync.snapshot, sync.analysisRevision ?? 0, rpc, options, sync.stamp);
    if (sync.sourceInfo) game.sourceInfoState = sync.sourceInfo;
    return game;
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

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  selectNode(nodeId: string): boolean {
    this.fire('navigate', { nodeId });
    return true;
  }

  /**
   * 导航并采用宿主返回的快照。
   * selectNode 是 fire-and-forget：快照事件若因版本栅栏/乱序被丢弃，界面会停在旧手数。
   * 这里用 navigate 的权威响应直接落快照，保证棋盘和手数同步。
   */
  async navigateTo(nodeId: string): Promise<boolean> {
    try {
      const payload = await this.rpc.call<{
        snapshot?: GameSnapshot;
        analysisRevision?: number;
        stamp?: RemoteSnapshotStamp;
      }>('navigate', { nodeId });
      if (!payload?.snapshot) return false;
      this.snapshotState = payload.snapshot;
      if (typeof payload.analysisRevision === 'number') this.revisionState = payload.analysisRevision;
      if (payload.stamp) this.stampState = payload.stamp;
      this.notify();
      return true;
    } catch (error) {
      this.options.onError?.(error);
      return false;
    }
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
    this.unsubscribe();
    this.listeners.clear();
  }

  private fire(type: string, payload: unknown): void {
    void this.rpc.call(type, payload).catch((error) => this.options.onError?.(error));
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      try { listener(); } catch { /* ignore renderer errors */ }
    }
  }
}
