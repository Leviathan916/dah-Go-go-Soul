import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '@gosoul/core';
import { RemoteGame, type RemoteRpc } from '../src/remote-game';

function snapshotAt(move: string): ReturnType<Game['getSnapshot']> {
  const g = Game.fromSgf(`(;GM[1]SZ[19];${move})`); g.goToEnd();
  return g.getSnapshot();
}

test('RemoteGame drops stale sync/snapshot stamps but accepts a newer docEpoch', async () => {
  let listener: ((event: { seq: number; type: string; payload: unknown; analysisRevision: number }) => void) | undefined;
  const base = { bootId: 'boot-a', docEpoch: 2, rev: 10 };
  const rpc: RemoteRpc = {
    async call<T>() { return { snapshot: snapshotAt('B[pd]'), analysisRevision: 1, stamp: base } as T; },
    subscribe(fn) { listener = fn; return () => { listener = undefined; }; },
  };
  const game = await RemoteGame.connect(rpc);
  const initial = JSON.stringify(game.getSnapshot().lastMove);
  listener!({ seq: 1, type: 'snapshot', analysisRevision: 1, payload: { snapshot: snapshotAt('B[dd]'), analysisRevision: 1, stamp: { ...base, rev: 9 } } });
  assert.equal(JSON.stringify(game.getSnapshot().lastMove), initial, 'stale rev dropped');
  listener!({ seq: 2, type: 'snapshot', analysisRevision: 2, payload: { snapshot: snapshotAt('B[qq]'), analysisRevision: 2, stamp: { ...base, docEpoch: 3, rev: 1 } } });
  assert.notEqual(JSON.stringify(game.getSnapshot().lastMove), initial, 'new docEpoch accepted');
  listener!({ seq: 3, type: 'snapshot', analysisRevision: 3, payload: { snapshot: snapshotAt('B[cc]'), analysisRevision: 3, stamp: { ...base, docEpoch: 3, rev: 1 } } });
  assert.notEqual(JSON.stringify(game.getSnapshot().lastMove), JSON.stringify(snapshotAt('B[cc]').lastMove), 'duplicate rev dropped');
  game.dispose();
});
