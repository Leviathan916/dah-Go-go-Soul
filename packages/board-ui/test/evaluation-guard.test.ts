import test from 'node:test';
import assert from 'node:assert/strict';
import { checkEvaluation, pickEvaluation, shouldAcceptEvaluation, type EvalIdentity, type StoredEvaluation } from '../src/evaluation-guard';

const id = (over: Partial<EvalIdentity> = {}): EvalIdentity => ({ gameEpoch: 1, nodeId: 'n5', analysisRevision: 3, ...over });
const stored = (over: Partial<EvalIdentity> = {}): StoredEvaluation<string> => ({ identity: id(over), evaluation: 'EV' });

test('fresh only when game, node and revision all match', () => {
  assert.equal(checkEvaluation(stored(), id()), 'fresh');
  assert.equal(checkEvaluation(null, id()), 'none');
  assert.equal(checkEvaluation(undefined, id()), 'none');
});

test('initial load: an evaluation stored with the snapshot identity is shown immediately (no effect needed)', () => {
  const p = pickEvaluation(stored(), id());
  assert.equal(p.evaluation, 'EV');
  assert.equal(p.dim, false);
});

test('navigating to another node never shows the old node’s candidates (same render, no flash)', () => {
  const p = pickEvaluation(stored({ nodeId: 'n5' }), id({ nodeId: 'n6' }));
  assert.equal(p.validity, 'other-node');
  assert.equal(p.evaluation, null);
});

test('loading another game with a reused node id does not leak the old evaluation', () => {
  const p = pickEvaluation(stored({ gameEpoch: 1, nodeId: 'n0' }), id({ gameEpoch: 2, nodeId: 'n0' }));
  assert.equal(p.validity, 'other-game');
  assert.equal(p.evaluation, null);
});

test('komi/rules change (older revision): still shown but dimmed and flagged stale — not silently shown as current', () => {
  const p = pickEvaluation(stored({ analysisRevision: 3 }), id({ analysisRevision: 4 }));
  assert.equal(p.validity, 'stale-revision');
  assert.equal(p.evaluation, 'EV');
  assert.equal(p.dim, true);
});

test('revision unknown on either side cannot invalidate; newer stored revision (snapshot lagging) stays fresh', () => {
  assert.equal(checkEvaluation(stored({ analysisRevision: null }), id({ analysisRevision: 4 })), 'fresh');
  assert.equal(checkEvaluation(stored({ analysisRevision: 3 }), id({ analysisRevision: undefined })), 'fresh');
  assert.equal(checkEvaluation(stored({ analysisRevision: 5 }), id({ analysisRevision: 4 })), 'fresh');
});

test('string revisions: unequal ones are treated as stale (conservative)', () => {
  assert.equal(checkEvaluation(stored({ analysisRevision: 'a' }), id({ analysisRevision: 'b' })), 'stale-revision');
  assert.equal(checkEvaluation(stored({ analysisRevision: 'a' }), id({ analysisRevision: 'a' })), 'fresh');
});

test('late events: accept only same game + same node + not-older revision', () => {
  assert.equal(shouldAcceptEvaluation(id(), id()), true);
  assert.equal(shouldAcceptEvaluation(id({ nodeId: 'n4' }), id()), false, 'late result for the previous node');
  assert.equal(shouldAcceptEvaluation(id({ gameEpoch: 0 }), id()), false, 'late result from the previous game');
  assert.equal(shouldAcceptEvaluation(id({ analysisRevision: 2 }), id({ analysisRevision: 3 })), false, 'computed under old komi');
  assert.equal(shouldAcceptEvaluation(id({ analysisRevision: 4 }), id({ analysisRevision: 3 })), true, 'snapshot event not here yet');
  assert.equal(shouldAcceptEvaluation(id({ analysisRevision: null }), id()), true);
});
