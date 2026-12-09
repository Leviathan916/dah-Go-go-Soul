import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, gtpToPoint, type Evaluation, type EvaluationMetadata } from '@gosoul/core';
import type { AnalysisEngine } from '@gosoul/engine';
import { CommentaryService } from '../src/commentary-service';

const meta: EvaluationMetadata = {
  perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction',
  rules: 'chinese', komi: 7.5, isFinal: true, visits: 100, analyzedAt: Date.now(),
};

const makeEval = (turn: number, actual: string): Evaluation => {
  const p = (gtp: string) => gtpToPoint(gtp, { w: 19, h: 19 }) ?? null;
  const cands = [
    { gtp: 'Q16', winrate: 0.55, score: 1.5, pv: ['Q16', 'D4'] },
    { gtp: 'R16', winrate: 0.52, score: 1.0, pv: ['R16'] },
  ];
  return {
    turn, toPlay: turn % 2 ? 'W' : 'B', visits: 100, winrate: 0.55, scoreLead: 1.5,
    isFinal: true, size: { w: 19, h: 19 }, metadata: meta,
    candidates: cands.map((c, i) => ({
      move: p(c.gtp), gtp: c.gtp, order: i, visits: 100, winrate: c.winrate, scoreLead: c.score,
      prior: 0.3, pv: c.pv.map(p),
    })),
    ownership: Array(361).fill(0.1),
  };
};

const setup = () => {
  const game = Game.fromSgf('(;GM[1]FF[4]SZ[19]KM[7.5]RU[chinese];B[qd];W[dd])');
  const line = game.lineThrough();
  game.evalCache.set(line[0]!.id, makeEval(0, 'R16'));
  game.evalCache.set(line[1]!.id, { ...makeEval(1, 'D16'), winrate: 0.53, scoreLead: 1.2 });
  const engine = { analyze: async () => makeEval(0, 'R16') } as unknown as AnalysisEngine;
  const service = new CommentaryService(game, engine, () => null);
  return { game, line, service };
};

test('CommentaryService: deterministic task without LLM', async () => {
  const { line, service } = setup();
  const result = await service.explainMove({ nodeId: line[1]!.id, docEpoch: 3 });
  assert.equal(result.task.schemaVersion, 1);
  assert.ok(result.result, 'deterministic fallback result');
  assert.equal(result.validation.valid, true);
  assert.ok(result.task.facts.some((x) => x.includes('R16')));
});

test('CommentaryService: followUp is stateless and uses current revision', async () => {
  const { game, line, service } = setup();
  const result = await service.followUp({
    nodeId: line[1]!.id, analysisRevision: game.analysisRevision, priorSummary: '上一轮', question: '为什么？',
  });
  assert.ok(result.answer.length > 0);
  assert.ok(result.answer.includes('候选') || result.answer.includes('Q16'));
});

test('CommentaryService: applyPv validates revision and writes candidate PV through applier', async () => {
  const { game, line, service } = setup();
  const calls: unknown[] = [];
  service.setVariationApplier(async (input) => { calls.push(input); return { ok: true }; });
  await service.applyPv({ nodeId: line[1]!.id, candidateGtp: 'Q16', analysisRevision: game.analysisRevision });
  assert.equal(calls.length, 1);
  assert.deepEqual((calls[0] as { moves: string[] }).moves, ['Q16', 'D4']);
  await assert.rejects(() => service.applyPv({ nodeId: line[1]!.id, candidateGtp: 'Q16', analysisRevision: game.analysisRevision + 1 }), /过期/);
});

test('CommentaryService: explainGame selects key moves from a report', async () => {
  const { line, service } = setup();
  const report = {
    gameId: 'g', boardSize: { w: 19, h: 19 }, rules: 'chinese', komi: 7.5,
    timeline: [{ nodeId: line[1]!.id, turn: 1, color: 'B', tier: 'blunder', scoreLoss: 9, winrateLoss: 0.3 }],
  };
  const result = await service.explainGame({ report: report as never, maxKeyMoves: 3 });
  assert.equal(result.moves.length, 1);
});

import { createGoCoachTools } from '@gosoul/coach';
import { createGoRpcHost } from '../src/rpc/host';
import { mkEngine } from '../../engine/test/helpers';

test('RPC + Coach: commentary methods are wired without changing existing tools', async () => {
  const { game, line, service } = setup();
  const engine = mkEngine();
  const coach = createGoCoachTools({ game, engine, commentary: service });
  const host = createGoRpcHost({ game, engine, coach, commentary: service });
  try {
    const rpc = await host.handle({ requestId: 'c1', type: 'commentaryExplainMove', payload: { nodeId: line[1]!.id, docEpoch: 0 } });
    assert.equal(rpc.ok, true);
    const data = rpc.payload as { task: { schemaVersion: number } };
    assert.equal(data.task.schemaVersion, 1);

    const tool = await coach.call('explain_move_with_evidence', { nodeId: line[1]!.id });
    assert.equal(tool.ok, true);
    assert.ok(coach.definitions.some((d) => d.name === 'explain_move_with_evidence'));
    assert.ok(coach.definitions.some((d) => d.name === 'explain_game_commentary'));
  } finally { host.close(); await engine.stop(); }
});

test('RPC: followUp / explainGame / applyPv branches are reachable', async () => {
  const { game, line, service } = setup();
  const engine = mkEngine();
  const coach = createGoCoachTools({ game, engine, commentary: service });
  const calls: unknown[] = [];
  service.setVariationApplier(async (input) => { calls.push(input); return { ok: true }; });
  const host = createGoRpcHost({ game, engine, coach, commentary: service });
  try {
    const follow = await host.handle({ requestId: 'f1', type: 'commentaryFollowUp', payload: {
      nodeId: line[1]!.id, analysisRevision: game.analysisRevision, priorSummary: '', question: '为什么',
    } });
    assert.equal(follow.ok, true);

    const gameRes = await host.handle({ requestId: 'g1', type: 'commentaryExplainGame', payload: {
      report: { timeline: [{ nodeId: line[1]!.id, turn: 1, color: 'B', tier: 'mistake', scoreLoss: 4, winrateLoss: 0.1 }] },
    } });
    assert.equal(gameRes.ok, true);

    const apply = await host.handle({ requestId: 'a1', type: 'commentaryApplyPv', payload: {
      nodeId: line[1]!.id, candidateGtp: 'Q16', analysisRevision: game.analysisRevision,
    } });
    assert.equal(apply.ok, true);
    assert.equal(calls.length, 1);
  } finally { host.close(); await engine.stop(); }
});

test('CommentaryService: explainGame only selects real problem moves, by winrateLoss', async () => {
  const game = Game.fromSgf('(;GM[1]FF[4]SZ[19]KM[7.5]RU[chinese];B[qd];W[dd];B[pq];W[dp];B[qq])');
  const line = game.lineThrough();
  const engine = { analyze: async () => makeEval(0, 'R16') } as unknown as AnalysisEngine;
  const service = new CommentaryService(game, engine, () => null);
  const report = {
    gameId: 'g', boardSize: { w: 19, h: 19 }, rules: 'chinese', komi: 7.5,
    timeline: [
      { nodeId: line[1]!.id, turn: 1, color: 'B', tier: 'inaccuracy', scoreLoss: 99, winrateLoss: 0.05 },
      { nodeId: line[2]!.id, turn: 2, color: 'W', tier: 'mistake', scoreLoss: 1, winrateLoss: 0.4 },
      { nodeId: line[3]!.id, turn: 3, color: 'B', tier: 'blunder', scoreLoss: 2, winrateLoss: 0.2 },
      { nodeId: line[4]!.id, turn: 4, color: 'W', tier: 'good', scoreLoss: 0, winrateLoss: 0 },
      { nodeId: line[5]!.id, turn: 5, color: 'B', tier: 'uncertain', scoreLoss: 0, winrateLoss: 0, needsAllowMoves: true },
    ],
  };
  const result = await service.explainGame({ report: report as never, maxKeyMoves: 8 });
  assert.equal(result.moves.length, 3, 'only inaccuracy/mistake/blunder');
  assert.equal(result.moves[0]!.task.evidence.moveNumber, 2, 'highest winrateLoss first');
  assert.equal(result.moves[1]!.task.evidence.moveNumber, 3);
  assert.equal(result.moves[2]!.task.evidence.moveNumber, 1);
  assert.equal(result.coverage.total, 5);
});

test('CommentaryService: explainGame does not fall back to non-problem moves', async () => {
  const { line, service } = setup();
  const report = {
    gameId: 'g', boardSize: { w: 19, h: 19 }, rules: 'chinese', komi: 7.5,
    timeline: [{ nodeId: line[1]!.id, turn: 1, color: 'B', tier: 'good', scoreLoss: 9, winrateLoss: 0.1 }],
  };
  const result = await service.explainGame({ report: report as never, maxKeyMoves: 8 });
  assert.equal(result.moves.length, 0);
});
