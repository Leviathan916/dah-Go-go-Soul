import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, gtpToPoint, type Evaluation, type EvaluationMetadata } from '@gosoul/core';
import {
  classifyMoveIssue,
  extractAnalysisEvidence,
  validateCommentaryResult,
  type AnalysisEvidence,
  type CommentaryResult,
} from '../src/index';

const meta: EvaluationMetadata = {
  perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction',
  rules: 'chinese', komi: 7.5, isFinal: true, visits: 100, analyzedAt: Date.now(),
};

const evalAt = (turn: number): Evaluation => {
  const p = gtpToPoint('Q16', { w: 19, h: 19 })!;
  const d4 = gtpToPoint('D4', { w: 19, h: 19 })!;
  return {
    turn, toPlay: turn % 2 ? 'W' : 'B', visits: 100, winrate: 0.5, scoreLead: 0,
    isFinal: true, size: { w: 19, h: 19 }, metadata: meta,
    candidates: [
      { move: p, gtp: 'Q16', order: 0, visits: 100, winrate: 0.5, scoreLead: 0, prior: 0.3, pv: [p] },
      { move: d4, gtp: 'D4', order: 1, visits: 100, winrate: 0.45, scoreLead: -3, prior: 0.2, pv: [d4] },
    ],
    ownership: Array(361).fill(0),
  };
};

const evidenceFor = async (sgf: string, nodeIndex = 1, docEpoch = 1): Promise<{ game: Game; ev: AnalysisEvidence }> => {
  const game = Game.fromSgf(sgf);
  const line = game.lineThrough();
  for (let i = 0; i < line.length; i++) game.evalCache.set(line[i]!.id, evalAt(i));
  const ev = await extractAnalysisEvidence({ game, nodeId: line[nodeIndex]!.id, docEpoch });
  return { game, ev };
};

const resultFor = (ev: AnalysisEvidence): CommentaryResult => ({
  schemaVersion: 1, gameId: ev.gameId, nodeId: ev.nodeId, moveNumber: ev.moveNumber,
  analysisRevision: ev.analysisRevision,
  ...(ev.docEpoch !== undefined ? { docEpoch: ev.docEpoch } : {}),
  topic: 'MISTAKE', severity: 'MISTAKE', actualMove: ev.actualMoveGtp,
  recommendedMove: ev.recommendedMoveGtp,
  evidenceRef: { source: 'KataGo', visits: ev.before?.visits ?? 0, analysisRevision: ev.analysisRevision },
  explanation: { observation: '证据内数值 50.0%、0.0 目、Q16。', reasoning: '按候选对照。', alternative: 'D4。', teachingPoint: '不编造。' },
  scope: 'global', confidence: 'MEDIUM', limitations: ['基于 KataGo 搜索估算，仅供参考，不代表绝对结论。'],
});

test('SGF matrix: standard 19, variations, missing close, 9x9/13x13', async () => {
  const std = await evidenceFor('(;GM[1]FF[4]SZ[19]KM[7.5]RU[chinese];B[qd];W[dd])', 1);
  assert.equal(std.ev.boardSize.w, 19);
  assert.equal(std.ev.moveNumber, 1);
  assert.equal(std.ev.actualMoveGtp, 'R16');

  const game = Game.fromSgf('(;GM[1]FF[4]SZ[19]KM[7.5];B[pd](;W[dd])(;W[qp]))');
  const line = game.lineThrough();
  const variation = line[1]!.children[0]!;
  for (const n of line) game.evalCache.set(n.id, evalAt(game.moveNumberOf(n)));
  game.evalCache.set(variation.id, evalAt(2));
  const vev = await extractAnalysisEvidence({ game, nodeId: variation.id });
  assert.equal(vev.moveNumber, 2, 'variation node is extracted independently');

  const truncated = Game.fromSgf('(;GM[1]FF[4]SZ[9]KM[7.5];B[ee];W[cc]');
  assert.equal(truncated.info.size.w, 9);
  const nine = await evidenceFor('(;GM[1]FF[4]SZ[9]KM[7.5];B[ee];W[cc])', 1);
  assert.equal(nine.ev.boardSize.w, 9);
  assert.equal(nine.ev.actualMoveGtp, 'E5');
  const thirteen = await evidenceFor('(;GM[1]FF[4]SZ[13]KM[7.5];B[gg];W[cc])', 1);
  assert.equal(thirteen.ev.boardSize.w, 13);
});

test('phase/topic matrix: opening, middlegame, endgame do not crash', async () => {
  const { ev } = await evidenceFor('(;GM[1]FF[4]SZ[19]KM[7.5];B[qd];W[dd])', 1);
  for (const phase of ['opening', 'middlegame', 'endgame'] as const) {
    const r = classifyMoveIssue({ evidence: ev, phase });
    assert.ok(['OPENING', 'UNKNOWN', 'ENDGAME', 'MISTAKE'].includes(r.topic));
  }
});

test('8 adversarial hallucination cases are rejected', async () => {
  const { ev } = await evidenceFor('(;GM[1]FF[4]SZ[19]KM[7.5];B[qd];W[dd])', 1);
  const expected = {
    gameId: ev.gameId, nodeId: ev.nodeId, moveNumber: ev.moveNumber, player: ev.player,
    boardSize: ev.boardSize, analysisRevision: ev.analysisRevision, minVisits: 10,
  };
  const cases: Array<[string, CommentaryResult, string]> = [
    ['wrong visits', { ...resultFor(ev), evidenceRef: { ...resultFor(ev).evidenceRef, visits: 9999 } }, 'RESULT_VISITS_MISMATCH'],
    ['wrong analysis revision', { ...resultFor(ev), analysisRevision: ev.analysisRevision + 1 }, 'RESULT_STALE_ANALYSIS_REVISION'],
    ['wrong doc epoch', { ...resultFor(ev), docEpoch: 99 }, 'RESULT_STALE_DOC_EPOCH'],
    ['fake percentage', { ...resultFor(ev), explanation: { ...resultFor(ev).explanation, observation: '黑胜率 82%。' } }, 'FABRICATED_NUMBER'],
    ['fake coordinate', { ...resultFor(ev), explanation: { ...resultFor(ev).explanation, alternative: '推荐 A1。' } }, 'FABRICATED_COORD'],
    ['wrong recommended', { ...resultFor(ev), recommendedMove: 'A1' }, 'RESULT_RECOMMENDED_MISMATCH'],
    ['wrong actual', { ...resultFor(ev), actualMove: 'A1' }, 'RESULT_ACTUAL_MISMATCH'],
    ['bad scope', { ...resultFor(ev), scope: 'galaxy' as never }, 'INVALID_SCOPE'],
  ];
  for (const [name, r, code] of cases) {
    const out = validateCommentaryResult(r, ev, expected);
    assert.equal(out.valid, false, name);
    assert.ok(out.violations.some((x) => x.code === code), `${name}: ${JSON.stringify(out.violations)}`);
  }
});
