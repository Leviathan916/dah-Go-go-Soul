import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, pointToSgf, type GameSnapshot } from '@gosoul/core';
import { RemoteGame, type RemoteRpc, type RemoteRpcEvent } from '../src/index';

const sgf = (n: number): string => '(;GM[1]SZ[19]KM[7.5]RU[Chinese]' +
  Array.from({ length: n }, (_, i) => `;${i % 2 ? 'W' : 'B'}[${pointToSgf({ x: i % 10, y: 2 * Math.floor(i / 10) + 1 })}]`).join('') + ')';

class FakeRpc implements RemoteRpc {
  calls: Array<{ type: string; payload: unknown }> = [];
  private readonly listeners = new Set<(event: RemoteRpcEvent) => void>();
  constructor(private snapshot: GameSnapshot, private navigateSnapshot?: GameSnapshot) {}
  async call<T>(type: string, payload?: unknown): Promise<T> {
    this.calls.push({ type, payload });
    if (type === 'sync') return { snapshot: this.snapshot } as T;
    if (type === 'navigate' && this.navigateSnapshot) return { snapshot: this.navigateSnapshot } as T;
    return {} as T;
  }
  subscribe(listener: (event: RemoteRpcEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  emit(event: RemoteRpcEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }
}

test('RemoteGame: snapshot cache, events, navigation and play all go through RPC', async () => {
  const source = Game.fromSgf(sgf(5));
  source.goToMove(2);
  const rpc = new FakeRpc(source.getSnapshot());
  const remote = await RemoteGame.connect(rpc);

  assert.equal(remote.getSnapshot().moveNumber, 2);
  assert.equal(remote.info.size.w, 19);
  assert.equal(remote.root.id, source.root.id);
  assert.ok(remote.current.children.length >= 1);
  assert.deepEqual(rpc.calls[0], { type: 'sync', payload: { sinceSeq: 0 } });

  let notified = 0;
  remote.subscribe(() => { notified++; });
  const nextSource = Game.fromSgf(sgf(3));
  const nextSnapshot = nextSource.getSnapshot();
  rpc.emit({ seq: 1, type: 'snapshot', payload: { snapshot: nextSnapshot }, analysisRevision: 0 });
  assert.equal(remote.getSnapshot().moveNumber, 0);
  assert.equal(notified, 1);

  rpc.calls.length = 0;
  const child = remote.getSnapshot().variations[0]!;
  remote.selectNode(child.id);
  assert.deepEqual(rpc.calls.at(-1), { type: 'navigate', payload: { nodeId: child.id } });

  remote.next();
  assert.equal(rpc.calls.at(-1)?.type, 'navigate');

  rpc.calls.length = 0;
  const played = remote.play({ x: 3, y: 3 });
  assert.equal(played.ok, true);
  assert.deepEqual(rpc.calls.at(-1), { type: 'play', payload: { point: { x: 3, y: 3 } } });

  remote.dispose();
  const before = notified;
  rpc.emit({ seq: 2, type: 'snapshot', payload: { snapshot: source.getSnapshot() }, analysisRevision: 0 });
  assert.equal(notified, before, 'dispose unsubscribes from snapshot events');
});

test('RemoteGame: navigateTo applies the authoritative response snapshot', async () => {
  const source = Game.fromSgf(sgf(5));
  const target = Game.fromSgf(sgf(4));
  target.goToMove(4);
  const rpc = new FakeRpc(source.getSnapshot(), target.getSnapshot());
  const remote = await RemoteGame.connect(rpc);
  let notified = 0;
  remote.subscribe(() => { notified++; });
  const ok = await remote.navigateTo(target.getSnapshot().currentId);
  assert.equal(ok, true);
  assert.equal(remote.getSnapshot().moveNumber, 4);
  assert.equal(rpc.calls.at(-1)?.type, 'navigate');
  assert.equal(notified, 1);
  remote.dispose();
});

test('RemoteGame: adoptSnapshot applies an authoritative response payload and notifies', async () => {
  const source = Game.fromSgf(sgf(5));
  const rpc = new FakeRpc(source.getSnapshot());
  const remote = await RemoteGame.connect(rpc);
  let notified = 0;
  remote.subscribe(() => { notified++; });

  const next = Game.fromSgf(sgf(3));
  next.goToMove(2);
  const stamp = { bootId: 'host-b', docEpoch: 4, rev: 12 };
  const applied = remote.adoptSnapshot({ snapshot: next.getSnapshot(), analysisRevision: 7, stamp });

  assert.equal(applied, true);
  assert.equal(remote.getSnapshot().moveNumber, 2);
  assert.equal(remote.analysisRevision, 7);
  assert.deepEqual(remote.stamp, stamp);
  assert.equal(notified, 1);
  remote.dispose();
});

test('RemoteGame: adoptSnapshot without a snapshot leaves state untouched', async () => {
  const source = Game.fromSgf(sgf(5));
  const rpc = new FakeRpc(source.getSnapshot());
  const remote = await RemoteGame.connect(rpc);
  let notified = 0;
  remote.subscribe(() => { notified++; });

  const applied = remote.adoptSnapshot({ analysisRevision: 9 });

  assert.equal(applied, false);
  assert.equal(remote.getSnapshot().moveNumber, 0);
  assert.equal(remote.analysisRevision, 0);
  assert.equal(notified, 0);
  remote.dispose();
});

test('RemoteGame: navigateTo 只采纳最新请求的响应，旧响应后到不得覆盖新手数', async () => {
  const source = Game.fromSgf(sgf(5));
  const target1 = Game.fromSgf(sgf(2));
  target1.goToMove(2);
  const target2 = Game.fromSgf(sgf(4));
  target2.goToMove(4);
  const pending: Array<{ resolve: (v: any) => void }> = [];
  const rpc: RemoteRpc = {
    call<T>(type: string): Promise<T> {
      if (type === 'sync') return Promise.resolve({ snapshot: source.getSnapshot() } as T);
      if (type === 'navigate') return new Promise<T>((resolve) => { pending.push({ resolve }); });
      return Promise.resolve({} as T);
    },
    subscribe: () => () => {},
  };
  const remote = await RemoteGame.connect(rpc);

  const p1 = remote.navigateTo(target1.getSnapshot().currentId);
  const p2 = remote.navigateTo(target2.getSnapshot().currentId);
  assert.equal(pending.length, 2);

  // 新请求先返回
  pending[1]!.resolve({ snapshot: target2.getSnapshot() });
  await p2;
  assert.equal(remote.getSnapshot().moveNumber, 4);

  // 旧请求后返回：不得覆盖
  pending[0]!.resolve({ snapshot: target1.getSnapshot() });
  await p1;
  assert.equal(remote.getSnapshot().moveNumber, 4, '旧响应不得覆盖新手数');
  remote.dispose();
});
