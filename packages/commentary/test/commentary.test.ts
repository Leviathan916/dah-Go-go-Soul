import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, gtpToPoint, type Evaluation, type EvaluationMetadata } from '@gosoul/core';
import {
  CommentaryEngine,
  analyzeStrategicContext,
  buildCommentaryTask,
  classifyMoveIssue,
  commentaryTaskToText,
  extractAnalysisEvidence,
  validateCommentaryResult,
  validateEvidence,
  validateTask,
  type AnalysisEvidence,
  type CommentaryResult,
} from '../src/index';

const meta = (overrides: Partial<EvaluationMetadata> = {}): EvaluationMetadata => ({
  perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction',
  rules: 'chinese', komi: 7.5, isFinal: true, visits: 100, analyzedAt: Date.now(), ...overrides,
});

const evalAt = (turn: number, opts: { winrate?: number; score?: number; visits?: number; candidates?: Array<[string, number, number, number, string[]]>; ownership?: number[] } = {}): Evaluation => {
  const pt = (gtp: string) => gtpToPoint(gtp, { w: 19, h: 19 }) ?? null;
  const candidates = (opts.candidates ?? [['Q16', 0.55, 1.5, 100, ['Q16', 'D4']]]).map(([gtp, winrate, scoreLead, visits, pv], i) => ({
    move: pt(gtp), gtp, order: i, visits, winrate, scoreLead, prior: 0.3,
    pv: pv.map((p) => pt(p)),
  }));
  return {
    turn, toPlay: turn % 2 === 0 ? 'B' : 'W', visits: opts.visits ?? 100,
    winrate: opts.winrate ?? 0.55, scoreLead: opts.score ?? 1.5,
    candidates, size: { w: 19, h: 19 }, isFinal: true, metadata: meta({ visits: opts.visits ?? 100 }),
    ...(opts.ownership ? { ownership: opts.ownership } : {}),
  };
};

const gameWithEvidence = () => {
  const game = Game.fromSgf('(;GM[1]FF[4]SZ[19]KM[7.5]RU[chinese]PB[黑方示例]PW[白方示例];B[qd];W[dd])');
  const line = game.lineThrough();
  const before = evalAt(0, { candidates: [['Q16', 0.55, 1.5, 100, ['Q16', 'D4']], ['R16', 0.5, 0.5, 100, ['R16']], ['D4', 0.52, 1.0, 80, ['D4', 'Q16']]], ownership: Array(361).fill(0.1) });
  const after = evalAt(1, { winrate: 0.53, score: 1.2, candidates: [['Q16', 0.53, 1.2, 100, ['Q16']]], ownership: Array(361).fill(0.12) });
  game.evalCache.set(line[0]!.id, before);
  game.evalCache.set(line[1]!.id, after);
  return { game, line, before, after };
};

test('extractor: reads before/after and builds legal candidates', async () => {
  const { game, line } = gameWithEvidence();
  const ev = await extractAnalysisEvidence({ game, nodeId: line[1]!.id });
  assert.equal(ev.moveNumber, 1);
  assert.equal(ev.player, 'B');
  assert.equal(ev.actualMoveGtp, 'R16');
  assert.equal(ev.recommendedMoveGtp, 'Q16');
  assert.equal(ev.candidates[0]!.pv[0], 'Q16');
  assert.ok(ev.before?.ownership);
  assert.ok(ev.ownershipSummary);
});

test('extractor: missing before is marked, not fabricated', async () => {
  const game = Game.fromSgf('(;GM[1]FF[4]SZ[19]KM[7.5];B[qd])');
  const line = game.lineThrough();
  const ev = await extractAnalysisEvidence({ game, nodeId: line[1]!.id });
  assert.equal(ev.before, undefined);
  assert.equal(ev.recommendedMoveGtp, null);
  assert.ok(ev.limitations.some((x) => x.includes('缺少落子前')));
});

test('classifier: uses same-root candidate loss and low visits', () => {
  const evidence = {
    schemaVersion: 1, gameId: 'g', nodeId: 'n', gameRevision: 1, analysisRevision: 1, boardSize: { w: 19, h: 19 },
    moveNumber: 1, player: 'B', actualMoveGtp: 'D4', recommendedMoveGtp: 'Q16',
    before: { winrateBlack: 0.55, scoreLeadBlack: 1.5, visits: 100, rules: 'chinese', komi: 7.5, candidates: [
      { gtp: 'Q16', winrateBlack: 0.55, scoreLeadBlack: 1.5, visits: 100, pv: ['Q16'] },
      { gtp: 'D4', winrateBlack: 0.45, scoreLeadBlack: -10, visits: 100, pv: ['D4'] },
    ] },
    candidates: [
      { gtp: 'Q16', winrateBlack: 0.55, scoreLeadBlack: 1.5, visits: 100, pv: ['Q16'] },
      { gtp: 'D4', winrateBlack: 0.45, scoreLeadBlack: -10, visits: 100, pv: ['D4'] },
    ],
    limitations: [],
  } satisfies AnalysisEvidence;
  const r = classifyMoveIssue({ evidence });
  assert.equal(r.tier, 'blunder');
  assert.equal(r.severity, 'BLUNDER');
  assert.ok((r.scoreLoss ?? 0) > 5);
});

test('validator: blocks missing recommended candidate and stale epoch', () => {
  const { game, line } = gameWithEvidence();
  return extractAnalysisEvidence({ game, nodeId: line[1]!.id }).then((ev) => {
    const bad = { ...ev, recommendedMoveGtp: 'A1' };
    const r = validateEvidence(bad, {
      gameId: ev.gameId, nodeId: ev.nodeId, moveNumber: 1, player: 'B',
      boardSize: { w: 19, h: 19 }, analysisRevision: ev.analysisRevision, docEpoch: 7,
    });
    assert.equal(r.valid, false);
    assert.ok(r.violations.some((x) => x.code === 'RECOMMENDED_NOT_IN_CANDIDATES'));
  });
});

test('generator: facts/inferences separated and deterministic without LLM', async () => {
  const { game, line } = gameWithEvidence();
  const engine = new CommentaryEngine(game);
  const built = await engine.buildTask({ nodeId: line[1]!.id, docEpoch: 3 });
  assert.equal(built.task.schemaVersion, 1);
  assert.ok(built.task.facts.some((x) => x.includes('Q16')));
  assert.ok(built.task.inferences.length > 0);
  assert.ok(built.task.limitations.some((x) => x.includes('仅供参考')));
  assert.equal(validateTask(built.task, {
    gameId: built.evidence.gameId, nodeId: built.evidence.nodeId, moveNumber: 1, player: 'B',
    boardSize: { w: 19, h: 19 }, analysisRevision: built.evidence.analysisRevision, docEpoch: 3,
  }).valid, true);
  assert.match(commentaryTaskToText(built.task), /【事实】/);
});

test('validator: result scope and disclaimer are structural checks', async () => {
  const { game, line } = gameWithEvidence();
  const ev = await extractAnalysisEvidence({ game, nodeId: line[1]!.id });
  const result: CommentaryResult = {
    schemaVersion: 1, gameId: ev.gameId, nodeId: ev.nodeId, moveNumber: ev.moveNumber,
    analysisRevision: ev.analysisRevision, topic: 'MISTAKE', severity: 'MISTAKE',
    actualMove: ev.actualMoveGtp, recommendedMove: ev.recommendedMoveGtp,
    evidenceRef: { source: 'KataGo', visits: 100, analysisRevision: ev.analysisRevision },
    explanation: { observation: 'o', reasoning: 'r', alternative: 'a', teachingPoint: 't' },
    scope: 'local', confidence: 'MEDIUM', limitations: ['数据不足'],
  };
  const r = validateCommentaryResult(result, ev, {
    gameId: ev.gameId, nodeId: ev.nodeId, moveNumber: 1, player: 'B',
    boardSize: { w: 19, h: 19 }, analysisRevision: ev.analysisRevision,
  });
  assert.ok(r.violations.some((x) => x.code === 'MISSING_DISCLAIMER'));
  assert.equal(r.valid, true); // 非 fatal
});

test('validator: stale docEpoch and fake PV are fatal, low visits is non-fatal', async () => {
  const { game, line } = gameWithEvidence();
  const ev = await extractAnalysisEvidence({ game, nodeId: line[1]!.id, docEpoch: 1 });
  const stale = validateEvidence({ ...ev, docEpoch: 2 }, {
    gameId: ev.gameId, nodeId: ev.nodeId, moveNumber: 1, player: 'B',
    boardSize: { w: 19, h: 19 }, analysisRevision: ev.analysisRevision, docEpoch: 1,
  });
  assert.ok(stale.violations.some((x) => x.code === 'STALE_DOC_EPOCH' && x.fatal));

  const fakePv = {
    ...ev,
    candidates: [{ ...ev.candidates[0]!, pv: ['A1'] }],
    recommendedMoveGtp: ev.candidates[0]!.gtp,
  };
  const pvResult = validateEvidence(fakePv, {
    gameId: ev.gameId, nodeId: ev.nodeId, moveNumber: 1, player: 'B',
    boardSize: { w: 19, h: 19 }, analysisRevision: ev.analysisRevision,
  });
  assert.ok(pvResult.violations.some((x) => x.code === 'PV_NOT_OWNED_BY_CANDIDATE' && x.fatal));

  const low = validateEvidence({ ...ev, before: { ...ev.before!, visits: 2 }, after: { ...ev.after!, visits: 2 } }, {
    gameId: ev.gameId, nodeId: ev.nodeId, moveNumber: 1, player: 'B',
    boardSize: { w: 19, h: 19 }, analysisRevision: ev.analysisRevision, minVisits: 50,
  });
  assert.ok(low.violations.some((x) => x.code === 'LOW_VISITS' && !x.fatal));
  assert.equal(low.valid, true);
});

test('extractor: explicit fillMissing uses engine without scanning whole game', async () => {
  const game = Game.fromSgf('(;GM[1]FF[4]SZ[19]KM[7.5];B[qd])');
  const line = game.lineThrough();
  const engine = {
    calls: 0,
    async analyze(spec: { size: { w: number; h: number } }) {
      this.calls++;
      return evalAt(0, { candidates: [['R16', 0.5, 0.5, 100, ['R16']]] });
    },
  };
  const ev = await extractAnalysisEvidence({ game, nodeId: line[1]!.id, engine, fillMissing: true, maxVisits: 50 });
  assert.equal(engine.calls, 2);
  assert.ok(ev.before);
  assert.ok(ev.after);
});

test('extractor: fillMissing refuses stale revision and does not write cache', async () => {
  const game = Game.fromSgf('(;GM[1]FF[4]SZ[19]KM[7.5];B[qd])');
  const line = game.lineThrough();
  let release!: (ev: Evaluation) => void;
  const engine = {
    calls: 0,
    analyze() {
      this.calls++;
      return new Promise<Evaluation>((resolve) => { release = resolve; });
    },
  };
  const pending = extractAnalysisEvidence({ game, nodeId: line[1]!.id, engine, fillMissing: true });
  await new Promise((r) => setTimeout(r, 0));
  game.setInfo({ komi: 6.5 });
  release(evalAt(0, { candidates: [['R16', 0.5, 0.5, 100, ['R16']]] }));
  await assert.rejects(() => pending, /补算期间/);
  assert.equal(game.evalCache.get(line[0]!.id), undefined);
});

test('validator: blocks fabricated percentage and coordinate in free text', async () => {
  const { game, line } = gameWithEvidence();
  const ev = await extractAnalysisEvidence({ game, nodeId: line[1]!.id });
  const result: CommentaryResult = {
    schemaVersion: 1, gameId: ev.gameId, nodeId: ev.nodeId, moveNumber: ev.moveNumber,
    analysisRevision: ev.analysisRevision, topic: 'MISTAKE', severity: 'MISTAKE',
    actualMove: ev.actualMoveGtp, recommendedMove: ev.recommendedMoveGtp,
    evidenceRef: { source: 'KataGo', visits: ev.before!.visits, analysisRevision: ev.analysisRevision },
    explanation: { observation: '黑胜率 82%，推荐 A1。', reasoning: '理由', alternative: '无', teachingPoint: '无' },
    scope: 'local', confidence: 'MEDIUM', limitations: ['基于 KataGo 搜索估算，仅供参考，不代表绝对结论。'],
  };
  const r = validateCommentaryResult(result, ev, {
    gameId: ev.gameId, nodeId: ev.nodeId, moveNumber: 1, player: 'B',
    boardSize: { w: 19, h: 19 }, analysisRevision: ev.analysisRevision,
  });
  assert.equal(r.valid, false);
  assert.ok(r.violations.some((x) => x.code === 'FABRICATED_NUMBER'));
  assert.ok(r.violations.some((x) => x.code === 'FABRICATED_COORD'));
});
