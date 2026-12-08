import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '@gosoul/core';
import { isBranchRoute, listBranches, nearestTrunkNode, trunkMoveCount, trunkNodeIds } from '../src/trunk';

const SGF = '(;GM[1]SZ[19]KM[7.5](;B[pd];W[dd];B[pp])(;B[dp];W[pq];B[qq]))';

test('trunk helpers use first-child mainline and preserve branch routes', () => {
  const game = Game.fromSgf(SGF);
  const snapshot = game.getSnapshot();
  assert.equal(trunkMoveCount(snapshot), 3);
  assert.equal(trunkNodeIds(snapshot).size, 4);
  const trunkLeaf = snapshot.tree.children[0]!.children[0]!.children[0]!;
  assert.equal(isBranchRoute(snapshot, trunkLeaf.id), false);

  const branch = snapshot.tree.children[1]!;
  game.selectNode(branch.id);
  const branched = game.getSnapshot();
  assert.equal(isBranchRoute(branched), true);
  assert.equal(nearestTrunkNode(branched), snapshot.tree.id);
  const branches = listBranches(snapshot);
  assert.equal(branches.length, 1);
  assert.equal(branches[0]!.nodeId, branch.id);
  assert.equal(branches[0]!.length, 3);
});
