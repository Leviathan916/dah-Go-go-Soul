import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, type GameSnapshot } from '@gosoul/core';
import { createGoCoachTools } from '@gosoul/coach';
import { RemoteGame, type RemoteRpc } from '@gosoul/board-ui';
import { createGoRpcHost, type SnapshotPayload, type SyncPayload } from '../src/index';
import { mkEngine } from '../../engine/test/helpers';

const sgf = '(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[pd];W[qq])';
function fixture() {
  const game = Game.fromSgf(sgf);
  const engine = mkEngine();
  const host = createGoRpcHost({ game, engine, coach: createGoCoachTools({game, engine}) });
  let seq = 0;
  const events: SnapshotPayload[] = [];
  host.subscribe(e => { if (e.type === 'snapshot') events.push(e.payload as SnapshotPayload); });
  const send = (type: string, payload?: unknown) => host.handle({ requestId: String(++seq), type, payload });
  const rpc: RemoteRpc = {
    async call<T>(type: string, payload?: unknown) {
      const response = await send(type, payload);
      assert.ok(response.ok, response.error?.message);
      return response.payload as T;
    },
    // Force all state updates to use the response.
    subscribe: () => () => {},
  };
  return { game, host, events, send, rpc };
}

test('one complete snapshot per replacement, cursor restored, invalid SGF keeps epoch', async t => {
  const { host, events, send, rpc } = fixture();
  t.after(() => host.close());
  const loaded = await rpc.call<SnapshotPayload>('loadSgf', {
    sgf, cursorPath: [{ color: 'B', point: { x: 15, y: 3 } }],
  });
  assert.equal(loaded.snapshot.moveNumber, 1);
  assert.deepEqual(events, [loaded]);
  assert.equal((await send('loadSgf', { sgf: 'bad' })).ok, false);
  assert.deepEqual((await rpc.call<SnapshotPayload>('snapshot')).stamp, loaded.stamp);
  assert.equal(events.length, 1);
});

test('stale navigation cannot move the host even with a valid destination in the new game', async t => {
  const { host, events, send, rpc, game } = fixture();
  t.after(() => host.close());
  const first = (await rpc.call<SyncPayload>('sync')).stamp!;
  const next = await rpc.call<SnapshotPayload>('loadSgf', { sgf });
  const nodeId = next.snapshot.line[1]!.id;
  for (const identity of [first, { ...next.stamp, bootId: 'other' }, { bootId: first.bootId }]) {
    const stale = await send('navigate', { nodeId, ...identity });
    assert.equal(stale.error?.code, 'STALE_DOCUMENT');
  }
  assert.equal(events.length, 1);
  assert.equal(game.getSnapshot().moveNumber, 0);
  const legacy = await rpc.call<SnapshotPayload>('navigate', { nodeId });
  assert.equal(legacy.snapshot.moveNumber, 1);
  assert.ok(legacy.snapshot.tree);
});

test('navigation reuses unchanged tree, falls back to full tree on edit with silent events', async t => {
  const { host, rpc, game } = fixture();
  t.after(() => host.close());
  const remote = await RemoteGame.connect(rpc);
  t.after(() => remote.dispose());
  const start = remote.getSnapshot();
  const nodeId = start.line[1]!.id;
  const stamp = remote.stamp!;
  const lean = await rpc.call<{snapshotWithoutTree: Omit<GameSnapshot, 'tree'>}>('navigate', {
    nodeId, bootId: stamp.bootId, docEpoch: stamp.docEpoch, knownTreeRev: stamp.treeRev,
  });
  assert.ok(lean.snapshotWithoutTree && !('tree' in lean.snapshotWithoutTree));
  assert.equal(await remote.navigateTo(nodeId), true);
  assert.equal(remote.getSnapshot().tree, start.tree);
  assert.deepEqual(remote.getSnapshot(), game.getSnapshot());
  game.setName(nodeId, 'edited');
  assert.equal(await remote.navigateTo(start.currentId), true);
  assert.notEqual(remote.getSnapshot().tree, start.tree);
  assert.deepEqual(remote.getSnapshot(), game.getSnapshot());
});

test('late, foreign, duplicate and unversioned responses cannot roll back a stamped game', async t => {
  const { host, rpc } = fixture();
  t.after(() => host.close());
  const remote = await RemoteGame.connect(rpc);
  t.after(() => remote.dispose());
  const old = await rpc.call<SnapshotPayload>('snapshot');
  const current = await rpc.call<SnapshotPayload>('loadSgf', { sgf });
  let count = 0;
  remote.subscribe(() => count++);
  assert.equal(remote.adoptSnapshot(current), true);
  for (const stamp of [undefined, old.stamp, current.stamp, { ...current.stamp!, bootId: 'old' }]) {
    assert.equal(remote.adoptSnapshot({ ...old, stamp }), false);
  }
  assert.equal(count, 1);
  assert.equal(remote.getSnapshot(), current.snapshot);
});

test('board sync preserves full board and status, full sync still supplies SGF and cache', async t => {
  const { host, rpc } = fixture();
  t.after(() => host.close());
  const full = await rpc.call<SyncPayload>('sync');
  const { sgf, evaluations, ...rest } = full;
  assert.ok(sgf && Array.isArray(evaluations));
  assert.deepEqual(await rpc.call('sync', { boardOnly: true }), rest);
});
