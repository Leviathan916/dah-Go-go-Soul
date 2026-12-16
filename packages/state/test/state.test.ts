import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Game, type Evaluation } from '@gosoul/core';
import { CONTRACT_VERSION, type SyncEnvelope } from '@gosoul/contracts';
import { evaluateGame } from '@gosoul/evaluator';
import {
  computePositionHash,
  computeRequestKey,
  GameSessionStore,
} from '../src/index';

function makeEval(winrate = 0.55): Evaluation {
  return {
    turn: 0,
    toPlay: 'B',
    visits: 100,
    winrate,
    scoreLead: 1.5,
    candidates: [],
    isFinal: true,
    size: { w: 19, h: 19 },
    metadata: {
      perspective: 'BLACK',
      scoreUnit: 'points',
      winrateUnit: 'fraction',
      rules: 'chinese',
      komi: 7.5,
      isFinal: true,
      visits: 100,
      analyzedAt: 1700000000000,
    },
  };
}

function makeEnvelope(game: Game, analysisRevision = 1): SyncEnvelope {
  return {
    schemaVersion: CONTRACT_VERSION,
    board: game.getSnapshot(),
    record: {
      info: game.info,
      sourceInfo: game.sourceInfo,
      sgf: game.toSgf(),
    },
    analysisRevision,
    engine: {
      schemaVersion: CONTRACT_VERSION,
      state: 'ready',
      queue: { pending: 0, inFlight: 0, delayed: 0 },
    },
  };
}

describe('@gosoul/state GameSessionStore & RequestKey lock', () => {
  it('hydrates from legacy SyncEnvelope and computes deterministic RequestKey', () => {
    const game = Game.create({ komi: 7.5, rules: 'chinese' });
    const store = new GameSessionStore();
    store.hydrateFromSync(makeEnvelope(game, 3), 'game-1');

    const s = store.getState().game.session!;
    assert.equal(s.gameId, 'game-1');
    assert.equal(s.analysisRevision, 3);
    assert.equal(s.currentPositionHash, computePositionHash(game.getSnapshot()));

    const k1 = computeRequestKey({
      gameId: 'game-1',
      positionHash: s.currentPositionHash,
      analysisRequestId: 'req-1',
      engineVersion: '1.18.2',
      modelId: 'b18',
      configHash: 'cfg-1',
      analysisRevision: 3,
    });
    const k2 = computeRequestKey({
      gameId: 'game-1',
      positionHash: s.currentPositionHash,
      analysisRequestId: 'req-1',
      engineVersion: '1.18.2',
      modelId: 'b18',
      configHash: 'cfg-1',
      analysisRevision: 4,
    });
    assert.notEqual(k1, k2);
  });

  it('hydrates from the real RPC SyncPayload shape (snapshot, not board)', () => {
    const game = Game.create({ komi: 7.5, rules: 'chinese' });
    const store = new GameSessionStore();
    store.hydrateFromSync({
      snapshot: game.getSnapshot(),
      sgf: game.toSgf(),
      sourceInfo: game.sourceInfo,
      analysisRevision: 4,
      engine: { state: 'ready', queue: { pending: 1, inFlight: 0, delayed: 0 }, version: '1.18.2', recentLogs: [] },
    }, 'rpc-game');
    const state = store.getState();
    assert.equal(state.game.session?.gameId, 'rpc-game');
    assert.equal(state.game.session?.analysisRevision, 4);
    assert.equal(state.engine?.schemaVersion, CONTRACT_VERSION);
    assert.equal(state.engine?.state, 'ready');
  });

  it('rejects stale analysis results after navigation or rule revision change', () => {
    const game = Game.create({ komi: 7.5, rules: 'chinese' });
    const store = new GameSessionStore();
    store.hydrateFromSync(makeEnvelope(game, 1), 'game-1');

    const lock = store.beginAnalysisRequest({
      analysisRequestId: 'req-10',
      engineVersion: '1.18.2',
      modelId: 'b18',
      configHash: 'cfg-1',
    });

    // User plays a move -> snapshot updates -> old lock invalidated
    game.play({ x: 3, y: 3 });
    store.applySnapshot(game.getSnapshot(), game.analysisRevision, 'game-1');

    const rejected = store.applyAnalysisResult(lock.requestKey, makeEval(0.60));
    assert.equal(rejected.accepted, false);
    assert.equal(store.getState().analysis.evaluation, null);

    // Start new request on new position -> accepted
    const lock2 = store.beginAnalysisRequest({
      analysisRequestId: 'req-11',
      engineVersion: '1.18.2',
      modelId: 'b18',
      configHash: 'cfg-1',
    });
    const ok = store.applyAnalysisResult(lock2.requestKey, makeEval(0.52));
    assert.equal(ok.accepted, true);
    assert.equal(store.getState().analysis.evaluation?.winrate, 0.52);

    // Change komi -> revision bumps -> marks evaluation stale & clears active lock (even with cached eval)
    game.evalCache.set(game.current.id, makeEval(0.52));
    game.setInfo({ komi: 6.5 });
    store.applySnapshot(game.getSnapshot(), game.analysisRevision, 'game-1');
    assert.equal(store.getState().analysis.stale, true);
    assert.equal(store.getState().analysis.activeRequestKey, null);
  });

  it('validates EvaluationReport against active GameSession and invalidates on engine failure', () => {
    const game = Game.create({ komi: 7.5, rules: 'chinese' });
    const store = new GameSessionStore();
    store.hydrateFromSync(makeEnvelope(game, 1), 'game-1');

    const report = evaluateGame({
      gameId: 'game-1',
      boardSize: { w: 19, h: 19 },
      rules: 'chinese',
      komi: 7.5,
      configHash: 'cfg-1',
      moves: [],
    });

    assert.equal(store.applyEvaluationReport(report, 'cfg-1'), true);
    assert.equal(store.applyEvaluationReport(report, 'wrong-cfg'), false);

    store.setEngineStatus({
      schemaVersion: CONTRACT_VERSION,
      state: 'failed',
      error: 'katago crashed',
      queue: { pending: 0, inFlight: 0, delayed: 0 },
    });
    assert.equal(store.getState().game.session?.analysisStatus, 'failed');
    assert.equal(store.getState().analysis.error, 'katago crashed');
  });
});
