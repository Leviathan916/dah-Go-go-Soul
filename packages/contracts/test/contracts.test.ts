import test from 'node:test';
import assert from 'node:assert/strict';

import { Game } from '@dsh-go/go-core';
import {
  ANALYSIS_REQUEST_SCHEMA, ANALYSIS_RESULT_SCHEMA, CONTRACT_VERSION, ENGINE_STATUS_SCHEMA,
  GAME_RECORD_SCHEMA, assertContractVersion, validateContract,
} from '../src/index';

const game = Game.fromSgf('(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[pd];W[dd])');
const spec = game.exportLine();

test('contracts: v1 请求/结果/状态/棋谱都能通过 schema 校验', () => {
  assert.equal(CONTRACT_VERSION, 1);
  assert.doesNotThrow(() => assertContractVersion(1));

  const request = { schemaVersion: 1, requestId: 'r1', position: spec, maxVisits: 200, topN: 5, includeOwnership: true, lane: 'live' };
  assert.deepEqual(validateContract(ANALYSIS_REQUEST_SCHEMA, request), { ok: true, errors: [] });

  const evaluation = {
    turn: 2, toPlay: 'B', visits: 200, winrate: 0.58, scoreLead: 1.2, candidates: [], isFinal: true,
    size: { w: 19, h: 19 },
    metadata: { perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction', rules: 'chinese', komi: 7.5, isFinal: true, visits: 200, analyzedAt: 1 },
  };
  const result = { schemaVersion: 1, requestId: 'r1', gameRevision: 1, analysisRevision: 2, evaluation };
  assert.deepEqual(validateContract(ANALYSIS_RESULT_SCHEMA, result), { ok: true, errors: [] });

  const status = { schemaVersion: 1, state: 'ready', pid: 123, queue: { pending: 0, inFlight: 1, delayed: 0 }, version: '1.18.2' };
  assert.deepEqual(validateContract(ENGINE_STATUS_SCHEMA, status), { ok: true, errors: [] });

  const record = { schemaVersion: 1, info: game.info, sourceInfo: game.sourceInfo, sgf: game.toSgf(), rootNodeId: game.root.id };
  assert.deepEqual(validateContract(GAME_RECORD_SCHEMA, record), { ok: true, errors: [] });
});

test('contracts: 版本不匹配与坏字段明确报错，不做隐式兼容', () => {
  assert.throws(() => assertContractVersion(2), /契约版本不兼容/);

  const bad = validateContract(ANALYSIS_REQUEST_SCHEMA, { schemaVersion: 2, requestId: '', position: {} });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => e.includes('schemaVersion') || e.includes('requestId')));

  const missing = validateContract(ANALYSIS_RESULT_SCHEMA, { schemaVersion: 1, requestId: 'x' });
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some((e) => e.includes('gameRevision') || e.includes('analysisRevision') || e.includes('evaluation')));
});
