import test from 'node:test';
import assert from 'node:assert/strict';
import type { Evaluation, PositionSpec } from '@dsh-go/go-core';
import { classify, computeLoss, computeLosses, pickKeyMoves, summarizeOwnership, validateArgs } from '../src/index';

const ev = (winrate: number, scoreLead: number): Evaluation =>
  ({
    turn: 0, toPlay: 'B', visits: 10, winrate, scoreLead, candidates: [], isFinal: true, size: { w: 19, h: 19 },
    metadata: { perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction', rules: 'chinese', komi: 7.5, isFinal: true, visits: 10, analyzedAt: 0 },
  });
const spec = (colors: ('B' | 'W')[]): PositionSpec => ({
  size: { w: 19, h: 19 }, komi: 7.5, rules: 'chinese', initialStones: [], initialPlayer: 'B', nodeIds: [],
  moves: colors.map((color, i) => ({ color, point: { x: i, y: 0 } })),
});

test('computeLoss uses the mover’s perspective for both colours', () => {
  const s = spec(['B', 'W']);
  const b = computeLoss(s, 1, ev(0.5, 2), ev(0.4, -1));
  assert.equal(b.lossScore, 3);
  assert.ok(Math.abs(b.lossWinrate - 0.1) < 1e-9);
  assert.equal(b.severity, 'mistake');
  const w = computeLoss(s, 2, ev(0.4, -1), ev(0.6, 4)); // 黑得 5 目 = 白损失 5 目
  assert.equal(w.lossScore, 5);
  assert.equal(w.moverScoreBefore, 1);
  assert.equal(w.moverScoreAfter, -4);
  const good = computeLoss(s, 1, ev(0.5, 2), ev(0.55, 3));
  assert.equal(good.lossScore, 0, 'gains are clamped to zero loss');
});

test('decided positions are not reported as blunders unless the result flips', () => {
  const s = spec(['B']);
  const stillWinning = computeLoss(s, 1, ev(0.99, 40), ev(0.95, 25));
  assert.equal(stillWinning.decided, true);
  assert.equal(stillWinning.severity, 'ok');
  const flipped = computeLoss(s, 1, ev(0.99, 40), ev(0.4, -2));
  assert.equal(flipped.decided, false);
  assert.equal(flipped.severity, 'blunder');
  assert.deepEqual(pickKeyMoves([stillWinning, flipped], { count: 5 }).map((l) => l.severity), ['blunder']);
  assert.equal(pickKeyMoves([stillWinning], { count: 5, includeDecided: true }).length, 1);
});

test('classify thresholds', () => {
  assert.deepEqual([0.5, 1, 3, 6].map(classify), ['ok', 'inaccuracy', 'mistake', 'blunder']);
});

test('summarizeOwnership: 3×3 zones, territory counts', () => {
  const size = { w: 19, h: 19 };
  const own = Array.from({ length: 361 }, (_, i) => ((i % 19) < 9 ? 0.9 : (i % 19) > 9 ? -0.9 : 0));
  const s = summarizeOwnership(own, size);
  assert.equal(s.zones.length, 9);
  assert.ok(s.zones[0]!.blackNetPoints > 0 && s.zones[2]!.blackNetPoints < 0);
  assert.equal(s.blackPoints, 9 * 19);
  assert.equal(s.undecidedPoints, 19);
});

test('validateArgs: nested checks', () => {
  const schema = { type: 'object' as const, required: ['m'], additionalProperties: false, properties: { m: { type: 'array' as const, minItems: 1, items: { type: 'string' as const } }, n: { type: 'integer' as const, minimum: 1 } } };
  assert.deepEqual(validateArgs(schema, { m: ['a'] }), []);
  assert.equal(validateArgs(schema, { m: [] }).length, 1);
  assert.equal(validateArgs(schema, { m: [1] }).length, 1);
  assert.equal(validateArgs(schema, { m: ['a'], n: 1.5 }).length, 1);
  assert.equal(validateArgs(schema, { m: ['a'], z: 1 }).length, 1);
  assert.equal(validateArgs(schema, 'x').length, 1);
});

const cand = (x: number, y: number, scoreLead: number, winrate = 0.5) => ({
  move: { x, y }, gtp: `${x},${y}`, order: 0, visits: 10, winrate, scoreLead, prior: 0.2, pv: [{ x, y }],
});
const evFull = (winrate: number, scoreLead: number, extra: Partial<Evaluation> = {}): Evaluation =>
  ({ ...ev(winrate, scoreLead), ...extra });

test('MoveQuality: candidate rank/gap and winrate signals drive educational importance', () => {
  const s = spec(['B']);
  // 实战下在 A1（候选第 3），AI 最佳点领先 5 目
  const before = evFull(0.5, 0, { candidates: [cand(3, 15, 3), cand(15, 3, 1), cand(0, 0, -2)] });
  const after = evFull(0.5, 0.5);
  const l = computeLoss(s, 1, before, after);
  assert.ok(l.quality.evidence.some((e) => e.code === 'candidate-rank'), 'records candidate rank evidence');
  assert.ok(l.quality.evidence.some((e) => e.code === 'best-gap'), 'records best-move gap evidence');
  assert.equal(l.quality.educationalImportance, 'high', 'rank 3 + 5-point gap is educationally important');

  const winrateSwing = computeLoss(s, 1, evFull(0.5, 0, { candidates: [cand(0, 0, 0)] }), evFull(0.3, -1));
  assert.equal(winrateSwing.quality.educationalImportance, 'high');
  assert.equal(winrateSwing.quality.evidence.find((e) => e.code === 'winrate-loss')?.value, 0.2);

  const medium = computeLoss(s, 1, evFull(0.5, 0, { candidates: [cand(0, 0, 0)] }), evFull(0.49, -3));
  assert.equal(medium.quality.educationalImportance, 'medium');

  const decided = computeLoss(s, 1, evFull(0.99, 40), evFull(0.95, 25));
  assert.equal(decided.quality.educationalImportance, 'low');
  assert.equal(decided.quality.severityByScore, 'ok');
  assert.ok(decided.quality.evidence.some((e) => e.code === 'decided'));

  const unknown = computeLoss(s, 1, evFull(0.5, 0), evFull(0.4, -1));
  assert.equal(unknown.quality.educationalImportance, 'unknown', 'missing candidates must be reported as unknown');
  assert.ok(unknown.quality.evidence.some((e) => e.code === 'missing-candidates'));
});

test('MoveQuality: lead flip and local territory flip are recorded', () => {
  const s = spec(['B']);
  const flipped = computeLoss(s, 1, evFull(0.55, 0, { candidates: [cand(0, 0, 0)] }), evFull(0.47, -0.5));
  assert.ok(flipped.quality.evidence.some((e) => e.code === 'lead-flip'));
  assert.equal(flipped.quality.educationalImportance, 'high', 'lead flip + 8% winrate loss is important');
  const smallFlip = computeLoss(s, 1, evFull(0.51, 0, { candidates: [cand(0, 0, 0)] }), evFull(0.49, -0.1));
  assert.equal(smallFlip.quality.educationalImportance, 'medium');

  const size = { w: 19, h: 19 };
  const beforeOwn = Array.from({ length: 361 }, () => -0.8);
  const afterOwn = Array.from({ length: 361 }, () => 0.8);
  const territory = computeLoss(
    s, 1,
    evFull(0.5, 0, { candidates: [cand(0, 0, 0)], ownership: beforeOwn }),
    evFull(0.5, 0, { ownership: afterOwn }),
  );
  const ev = territory.quality.evidence.find((e) => e.code === 'territory-flip');
  assert.ok(ev, 'ownership flip near the move is recorded');
  assert.ok((ev?.value ?? 0) >= 2);
});

test('pickKeyMoves: multi-signal ordering (6.4 scenarios 1–4)', () => {
  const s = spec(['B', 'W', 'B']);
  const withPlayed = (e: Evaluation, point: { x: number; y: number }): Evaluation =>
    ({ ...e, candidates: [cand(point.x, point.y, e.scoreLead)] });

  const e0 = withPlayed(evFull(0.5, 0), { x: 0, y: 0 });
  const e1 = withPlayed(evFull(0.2, -8), { x: 1, y: 0 });   // 五五开关键失误（黑 -0.3 胜率）
  const e2 = withPlayed(evFull(0.18, -10), { x: 2, y: 0 }); // 正确弃子？目差再降 2 目、胜率只降 2%
  const e3 = withPlayed(evFull(0.06, -10.4), { x: 3, y: 0 }); // 目差只降 0.4，但胜率降 12%
  const losses = computeLosses(s, [e0, e1, e2, e3]);
  assert.equal(losses[0]!.quality.educationalImportance, 'high');
  assert.equal(losses[1]!.quality.educationalImportance, 'low', 'sacrifice with small eval change is not inflated');
  assert.equal(losses[2]!.quality.educationalImportance, 'high', 'small score loss with big winrate loss is important');

  const picked = pickKeyMoves(losses, { count: 3, minLoss: 0 });
  assert.deepEqual(picked.map((l) => l.moveNumber), [1, 3, 2]);
  assert.ok(picked[0]!.reasons.some((r) => r.includes('胜率下降')));
  assert.ok(picked[0]!.reasons.length >= 2, 'each key move records all triggered reasons');

  // 大优局面中损失多但胜负未定的一手：默认不作为关键手
  const decidedLoss = computeLoss(spec(['B']), 1, evFull(0.99, 40), evFull(0.95, 25));
  assert.deepEqual(pickKeyMoves([decidedLoss], { count: 5 }), []);
  assert.equal(pickKeyMoves([decidedLoss], { count: 5, includeDecided: true }).length, 1);
});
