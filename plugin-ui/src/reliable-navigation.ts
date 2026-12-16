import { createHttpTransport, type HttpTransportOptions, type NavigationReceipt, type GoRpcResponse } from '@gosoul/dsh-adapter';
import type { RemoteGame, RemoteSnapshotStamp } from '@gosoul/board-ui';
import type { GameSnapshot } from '@gosoul/core';

type Grant = { prefix: string; token: string; bootId: string; publicKey: JsonWebKey; idleMs: number };
type Pending = { id: string; payload: Record<string, unknown>; receipt?: NavigationReceipt; consumed?: boolean };
type State = { snapshot: GameSnapshot; stamp: RemoteSnapshotStamp; analysisRevision?: number };
type Reply = Partial<State> & { snapshotWithoutTree?: Omit<GameSnapshot, 'tree'>; replay?: boolean; superseded?: boolean };
const HEADER = 'x-gosoul-navigation';
const REJECTED = new Set(['STALE_DOCUMENT','NOT_FOUND','NAVIGATION_BUSY','WINDOW_FULL','SEQUENCE_GAP','PAGE_BUSY','BAD_REQUEST','SPACE_CLOSED']);

/** Owns exactly one page grant and at most one unresolved command. */
export class ReliableNavigation {
  readonly transport;
  private readonly options: HttpTransportOptions;
  private readonly fetchImpl: typeof fetch;
  private grant?: Grant;
  private pending?: Pending;
  private seq = 0;
  private readSeq = 0;
  private lastUse = 0;
  private busy = false;
  private closed = false;
  private negotiated = false;
  private legacy = false;
  private recoverySync = false;

  constructor(options: HttpTransportOptions, private readonly grantEndpoint: string,
      private readonly report: (message: string) => void) {
    this.fetchImpl = (options.fetchImpl ?? fetch).bind(globalThis);
    this.options = { ...options, fetchImpl: (input, init) => {
      if (this.grant && init?.method === 'POST') {
        const headers = new Headers(init.headers);
        headers.set(HEADER, this.grant.token);
        return this.fetchImpl(input, { ...init, headers, redirect: 'error' });
      }
      return this.fetchImpl(input, init);
    }};
    this.transport = createHttpTransport(this.options);
  }

  private async seal(grant: Grant): Promise<void> {
    try { await this.fetchImpl(this.grantEndpoint, { method: 'DELETE', headers: { [HEADER]: grant.token }, keepalive: true, redirect: 'error' }); }
    catch { /* Lost close never means a command is confirmed. Host retains unresolved records. */ }
  }

  private async release(): Promise<void> {
    const grant = this.grant;
    this.grant = undefined;
    this.options.navigationKey = undefined;
    if (grant) await this.seal(grant);
  }

  private async syncAfterRecovery(game: RemoteGame): Promise<void> {
    // Unique read ID; never use an abandoned command ID or replay a gesture.
    const read = await this.transport.call({ requestId: `nav-recovery-${crypto.randomUUID()}`, type: 'snapshot' });
    const data = read.payload as (State & { replacing?: boolean }) | undefined;
    if (this.closed || !read.ok || !data?.stamp || !data.snapshot?.tree || data.replacing ||
        data.snapshot.version !== data.stamp.rev || data.stamp.bootId !== game.stamp?.bootId) {
      throw Error('页面恢复后尚未同步，请重试');
    }
    game.adoptSnapshot(data);
    const at = game.stamp;
    if (!at || at.bootId !== data.stamp.bootId || game.getSnapshot().version !== at.rev ||
        !(at.docEpoch > data.stamp.docEpoch || (at.docEpoch === data.stamp.docEpoch &&
          (at.rev > data.stamp.rev || (at.rev === data.stamp.rev && at.treeRev === data.stamp.treeRev &&
            game.current.id === data.snapshot.currentId))))) throw Error('页面恢复后尚未同步，请重试');
    this.recoverySync = false;
    this.report('已重新读取权威棋局，请重新选择导航位置');
  }

  private async open(game: RemoteGame): Promise<boolean | undefined> {
    const stamp = game.stamp;
    // An older host may not expose the versioned tree contract at all.
    if (!stamp?.bootId || stamp.treeRev === undefined) return this.negotiated ? false : undefined;
    if (!Number.isSafeInteger(stamp.rev) || !Number.isSafeInteger(stamp.treeRev)) return false;
    if (this.legacy && !this.negotiated) return undefined;
    if (this.grant && this.grant.bootId === stamp.bootId && Date.now() - this.lastUse < this.grant.idleMs / 2) return true;
    if (this.grant) await this.release();
    if (this.closed) return false;
    const response = await this.fetchImpl(this.grantEndpoint, { method: 'POST', headers: { 'x-gosoul-navigation-open': '1' }, cache: 'no-store', redirect: 'error' });
    if (response.status === 404 && !this.negotiated) { this.legacy = true; return undefined; }
    if (response.status === 409) {
      this.negotiated = true; // Never downgrade after a capacity refusal.
      // The host alone decides which terminated Peer pages are reclaimable.
      // Set the sync fence before requesting mutation, even if its reply is lost.
      const pressure = await response.json().catch(() => undefined) as { reapTerminated?: unknown } | undefined;
      if (pressure?.reapTerminated === true) {
        if (this.closed) return false;
        this.recoverySync = true;
        const reaped = await this.fetchImpl(this.grantEndpoint, { method: 'POST',
          headers: { 'x-gosoul-navigation-reap': stamp.bootId }, cache: 'no-store', redirect: 'error' });
        if (!reaped.ok) throw Error(`已终止页面回收未完成（HTTP ${reaped.status}），请重新同步`);
        await this.syncAfterRecovery(game);
        return false;
      }
      if (this.closed || typeof globalThis.confirm !== 'function' ||
          !globalThis.confirm('导航页面已满。是否放弃当前 DSH 身份下空闲至少15分钟、可安全释放页面的未确认导航回执（DSH 共享浏览器 owner 的其他页面也可能受影响）？旧导航不重发，棋局不回滚；恢复后请重新选择。')) {
        this.report('导航页面容量已满，未放弃任何回执'); return false;
      }
      if (this.closed) return false;
      this.recoverySync = true; // Also required if the recovery response is lost.
      const recovered = await this.fetchImpl(this.grantEndpoint, { method: 'POST',
        headers: { 'x-gosoul-navigation-recover': stamp.bootId }, cache: 'no-store', redirect: 'error' });
      if (!recovered.ok) throw Error(`页面恢复未完成（HTTP ${recovered.status}），请重新同步`);
      await this.syncAfterRecovery(game);
      return false;
    }
    if (!response.ok) throw Error(`可靠导航初始化失败（HTTP ${response.status}）`);
    const g = await response.json() as Grant;
    if (!g || typeof g.token !== 'string' || !/^[0-9a-f]{64}$/.test(g.token) || typeof g.prefix !== 'string' ||
        typeof g.bootId !== 'string' || !g.prefix.startsWith(`@nav/e1/${g.bootId}/`) ||
        !Number.isSafeInteger(g.idleMs) || g.idleMs <= 0 || !g.publicKey) throw Error('无效导航授权');
    this.negotiated = true;
    if (this.closed || g.bootId !== stamp.bootId || game.stamp?.bootId !== g.bootId) { await this.seal(g); return false; }
    try {
      const key = await crypto.subtle.importKey('jwk', g.publicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      if (this.closed || game.stamp?.bootId !== g.bootId) { await this.seal(g); return false; }
      this.options.navigationKey = Promise.resolve(key);
    } catch (e) { await this.seal(g); throw e; }
    this.grant = g;
    this.seq = 0;
    this.lastUse = Date.now();
    return true;
  }

  private target(game: RemoteGame, r: NavigationReceipt): boolean {
    const at = game.stamp;
    return !!at && at.bootId === r.bootId && at.docEpoch === r.docEpoch && at.rev >= r.rev &&
      game.getSnapshot().version === at.rev && game.current.id === r.nodeId;
  }

  private covers(game: RemoteGame, r: NavigationReceipt): boolean {
    const at = game.stamp;
    return !!at && at.bootId === r.bootId && game.getSnapshot().version === at.rev &&
      (at.docEpoch > r.docEpoch || (at.docEpoch === r.docEpoch && (at.rev > r.rev ||
        (at.rev === r.rev && at.treeRev === r.treeRev && game.current.id === r.nodeId))));
  }

  private async settle(game: RemoteGame, p: Pending, reply?: GoRpcResponse, tree?: GameSnapshot['tree']): Promise<boolean> {
    if (this.closed) return false;
    if (!p.receipt) {
      p.receipt = reply?.navigationReceipt;
      if (!p.receipt) {
        const read = await this.transport.call({ requestId: `${p.id}/read/${++this.readSeq}`, type: 'navigationReceipt',
          payload: { ...p.payload, commandId: p.id } });
        if (read.ok) p.receipt = read.payload as NavigationReceipt;
      }
    }
    const r = p.receipt;
    if (!r || this.closed) { this.report('导航结果未知；只允许查询，不自动重发'); return false; }
    if (!p.consumed) {
      const data = reply?.ok ? reply.payload as Reply : undefined;
      const snapshot = data?.snapshot ?? (data?.snapshotWithoutTree && tree ? { ...data.snapshotWithoutTree, tree } : undefined);
      if (snapshot && data?.stamp && data.stamp.bootId === r.bootId && data.stamp.docEpoch === r.docEpoch &&
          data.stamp.rev === r.rev && data.stamp.treeRev === r.treeRev && snapshot.currentId === r.nodeId) {
        game.adoptSnapshot({ ...data, snapshot });
      }
      if (!this.covers(game, r)) {
        // This is a read only. Never construct a board out of a receipt.
        const read = await this.transport.call({ requestId: `${p.id}/state/${++this.readSeq}`, type: 'snapshot' });
        if (read.ok && !this.closed) game.adoptSnapshot(read.payload as State);
      }
    }
    const consume = (actual: NavigationReceipt): boolean => {
      if (this.closed || actual !== r || !Object.isFrozen(r) || r.requestId !== p.id || !this.covers(game, r)) return false;
      p.consumed = true;
      return true;
    };
    let ack = await this.transport.confirmNavigation(r, consume);
    if (!this.closed && ack.error?.code === 'ACK_UNKNOWN') ack = await this.transport.confirmNavigation(r, consume);
    // RETIRED here is a floor response to an ACK of the exact already-consumed
    // verified receipt, not a substitute for a missing navigation result.
    if (!this.closed && p.consumed && (ack.ok || ack.error?.code === 'RETIRED')) {
      this.pending = undefined;
      return this.target(game, r);
    }
    if (!this.closed) this.report('导航确认未完成；保留原回执，下一次操作先查询或确认');
    return false;
  }

  async navigate(game: RemoteGame, node: string): Promise<boolean | undefined> {
    if (this.closed || this.busy) return false;
    this.busy = true;
    try {
      if (this.recoverySync) { await this.syncAfterRecovery(game); return false; }
      if (this.pending) {
        if (this.grant?.bootId !== game.stamp?.bootId) {
          this.pending = undefined; // Old boot outcome remains unknown; never replay it.
          await this.release();
          this.report('宿主已重启，旧导航结果未知，请重新选择');
          return false;
        }
        this.lastUse = Date.now();
        await this.settle(game, this.pending);
        // The new gesture is not sent while recovering the previous result.
        return false;
      }
      const before = game.stamp;
      const ready = await this.open(game);
      if (this.closed) return false;
      const s = game.stamp;
      if (ready === undefined && !before && !s) return undefined;
      if (!before || !s || s.bootId !== before.bootId || s.docEpoch !== before.docEpoch || s.treeRev !== before.treeRev) return false;
      if (ready !== true) return ready;
      if (!this.grant || this.grant.bootId !== s.bootId || !Number.isSafeInteger(s.treeRev) || !Number.isSafeInteger(s.rev)) return false;
      const tree = game.getSnapshot().tree;
      const p: Pending = { id: this.grant.prefix + (++this.seq), payload: { nodeId: node,
        bootId: s.bootId, docEpoch: s.docEpoch, knownTreeRev: s.treeRev, expectedTreeRev: s.treeRev,
        expectedRev: s.rev, evalFence: 1, fromNode: game.current.id } };
      this.pending = p;
      this.lastUse = Date.now();
      const reply = await this.transport.call({ requestId: p.id, type: 'navigate', payload: p.payload });
      if (this.closed) return false;
      if (!reply.ok && !reply.navigationReceipt && REJECTED.has(reply.error?.code ?? '')) {
        this.pending = undefined;
        await this.release(); // A rejected sequence may not have entered its window.
        this.report(reply.error?.message ?? '导航被拒绝');
        return false;
      }
      return await this.settle(game, p, reply, tree);
    } catch (e) {
      if (!this.closed) this.report(e instanceof Error ? e.message : String(e));
      return false;
    } finally { this.busy = false; }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.transport.close?.();
    const g = this.grant;
    if (g) void this.seal(g);
  }
}
