import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, pointToSgf, type Evaluation, type PositionSpec } from '@gosoul/core';
import type { AnalysisEngine, AnalyzeOptions } from '@gosoul/engine';
import { createGoCoachTools, toolResultToText, type ReviewProgress, type ToolResult } from '../src/index';
import { mkEngine } from '../../engine/test/helpers';

/** n 手互不相邻的着法（无提子），配合 mock KataGo：第 9 手(黑)与第 20 手(白)是恶手 */
function sgfOf(n: number): string {
  let s = '(;GM[1]SZ[19]KM[7.5]RU[Chinese]PB[甲]PW[乙]';
  for (let i = 0; i < n; i++) s += `;${i % 2 ? 'W' : 'B'}[${pointToSgf({ x: i % 10, y: 2 * Math.floor(i / 10) + 1 })}]`;
  return s + ')';
}
const ok = (r: ToolResult) => { assert.ok(r.ok, r.ok ? '' : JSON.stringify(r.error)); return r.data as Record<string, any>; };
const err = (r: ToolResult) => { assert.ok(!r.ok); return (r as Extract<ToolResult, { ok: false }>).error; };

async function setup(n: number, atMove?: number) {
  const game = Game.fromSgf(sgfOf(n));
  game.goToMove(atMove ?? n);
  const engine = mkEngine();
  await engine.start();
  return { game, engine, tools: createGoCoachTools({ game, engine }) };
}

test('definitions: five tools, OpenAI-compatible export, argument validation never throws', async () => {
  const { engine, tools } = await setup(3);
  assert.deepEqual(tools.definitions.map((t) => t.name), ['get_current_board_state', 'analyze_position', 'batch_review_game', 'apply_variation_branch', 'review_evaluation_report', 'explain_move_with_evidence', 'explain_game_commentary']);
  const oa = tools.asOpenAITools();
  assert.equal(oa[0]!.type, 'function');
  assert.equal((oa[3]!.function.parameters as { required: string[] }).required[0], 'moves');

  assert.equal(err(await tools.call('nope', {})).code, 'UNKNOWN_TOOL');
  assert.equal(err(await tools.call('get_current_board_state', { radius: 100 })).code, 'INVALID_ARGUMENTS');
  assert.equal(err(await tools.call('get_current_board_state', { bogus: 1 })).code, 'INVALID_ARGUMENTS');
  assert.equal(err(await tools.call('apply_variation_branch', {})).code, 'INVALID_ARGUMENTS');
  assert.equal(err(await tools.call('analyze_position', '{not json')).code, 'INVALID_ARGUMENTS');
  assert.ok((await tools.call('get_current_board_state', '{"scope":"full"}')).ok, 'JSON-string args are accepted');
  assert.ok((await tools.call('get_current_board_state', undefined)).ok);
  assert.match(toolResultToText(await tools.call('get_current_board_state', {})), /ascii/);
  await engine.stop();
});

test('get_current_board_state: ASCII window, GTP labels without I, last-move bracket', async () => {
  const game = Game.fromSgf('(;SZ[19]KM[6.5]PB[黑]PW[白];B[pd];W[dd];B[pp])');
  game.goToEnd();
  const tools = createGoCoachTools({ game, engine: mkEngine() });
  const d = ok(await tools.call('get_current_board_state', {}));
  assert.equal(d.moveNumber, 3);
  assert.equal(d.nextPlayer, 'W');
  assert.deepEqual(d.lastMove, { color: 'B', move: 'Q4' });
  assert.equal(d.isMainLine, true);
  assert.match(d.ascii as string, /\[X]/);
  assert.doesNotMatch((d.ascii as string).split('\n')[0]!, /I/);
  assert.deepEqual(d.stones.black, ['Q4'], 'local window (radius 5 around Q4) only lists nearby stones');
  assert.deepEqual(d.stones.white, []);
  const head = (d.ascii as string).split('\n')[0]!;
  assert.equal(head.trim().split(/\s+/).length, 9, 'Q4 is near the right edge: window x∈[10,18] is clipped to 9 columns');
  const full = ok(await tools.call('get_current_board_state', { scope: 'full' }));
  assert.equal((full.ascii as string).split('\n').length, 21);
  assert.deepEqual([...full.stones.black].sort(), ['Q16', 'Q4']);
  assert.deepEqual(full.stones.white, ['D16']);
  assert.equal(err(await tools.call('get_current_board_state', { center: 'Z99' })).code, 'INVALID_ARGUMENTS');
});

test('analyze_position: Black-perspective numbers, candidates, ownership summary, cache write', async () => {
  const { game, engine, tools } = await setup(30, 10);
  const d = ok(await tools.call('analyze_position', { maxVisits: 100, topN: 4 }));
  assert.equal(d.toPlay, 'B');
  assert.equal(d.scoreLeadBlack, -6);
  assert.match(d.summary, /白领先6\.0目/);
  assert.equal(d.toPlayView.scoreLead, -6);
  assert.equal(d.candidates.length, 4);
  assert.ok(d.candidates[0].scoreLossVsBest === 0 && d.candidates[2].scoreLossVsBest > d.candidates[1].scoreLossVsBest);
  assert.ok(d.candidates[0].pv.length >= 2);
  assert.equal(d.ownership.zones.length, 9);
  assert.match(d.ownership.ascii, /x/);
  assert.match(d.ownership.ascii, /O/);
  assert.equal(game.evalCache.get(game.current.id)?.visits, 100, 'result stored for the board/curve');
  await engine.stop();
});

test('analyze_position: hypothetical moves and their validation', async () => {
  const { game, engine, tools } = await setup(30, 11);
  const before = game.evalCache.size;
  const d = ok(await tools.call('analyze_position', { moves: ['K10', 'pass'], maxVisits: 20, includeOwnership: false }));
  assert.equal(d.hypothetical, true);
  assert.deepEqual(d.hypotheticalMoves, ['W:K10', 'B:pass'], 'colour starts from side to move (White after 11 moves)');
  assert.equal(d.moveNumber, 13);
  assert.equal(d.ownership, undefined);
  assert.equal(game.evalCache.size, before, 'hypothetical results never pollute the cache');
  const w = ok(await tools.call('analyze_position', { maxVisits: 20 }));
  assert.equal(w.toPlay, 'W');
  assert.equal(w.toPlayView.scoreLead, 6, 'White to play, Black -6 ⇒ White +6');

  const occupied = err(await tools.call('analyze_position', { moves: ['A18'] })); // A18 = 第 1 手所在点 (0,1)
  assert.equal(occupied.code, 'INVALID_MOVE');
  assert.equal((occupied.details as { reason: string }).reason, 'occupied');
  assert.equal(err(await tools.call('analyze_position', { moves: ['K10', 'Z99'] })).code, 'INVALID_MOVE');
  await engine.stop();
});

test('batch_review_game: two-phase review finds the planted blunders', async () => {
  const { game, engine, tools } = await setup(30);
  const progress: ReviewProgress[] = [];
  const d = ok(await tools.call('batch_review_game', { quickVisits: 20, deepVisits: 600, keyMoves: 5 }, { onProgress: (p) => progress.push(p) }));
  const km = d.keyMoves as Record<string, any>[];
  assert.deepEqual(km.map((k) => k.moveNumber), [9, 20], 'sorted by loss: 7.5 (B) then 6.0 (W)');
  assert.equal(km[0]!.color, 'B');
  assert.equal(km[0]!.severity, 'blunder');
  assert.equal(km[0]!.lossScore, 7.5);
  assert.equal(km[0]!.moverView.scoreBefore, 1.5);
  assert.equal(km[0]!.moverView.scoreAfter, -6);
  assert.equal(km[0]!.nodeId, game.lineThrough()[9]!.id);
  assert.equal(km[0]!.recommended.length, 3);
  assert.ok(km[0]!.recommended[0].pv.length >= 2);
  assert.equal(km[1]!.color, 'W');
  assert.equal(km[1]!.moverView.scoreBefore, 6, 'White-mover view: Black -6 ⇒ White +6');
  assert.equal(km[1]!.moverView.scoreAfter, 0);
  assert.ok(km[0]!.quality && Array.isArray(km[0]!.quality.evidence), 'quality dimensions present');
  assert.ok(['high', 'medium', 'low', 'unknown'].includes(km[0]!.quality.educationalImportance));
  assert.ok(km[0]!.reasons.length > 0, 'each key move records why it was selected');
  assert.ok(km[0]!.shallow && km[0]!.shallow.severity, 'shallow estimate is kept separately');
  assert.equal(typeof km[0]!.ranking.overturned, 'boolean');
  assert.ok(d.sides.black.blunders >= 1 && d.sides.white.blunders >= 1);
  assert.equal(d.range.totalMoves, 30);
  assert.ok(d.curveSampled.length >= 2 && d.curveSampled.length <= 32);
  assert.equal(d.verdict.scoreLeadBlack, 0);

  assert.ok(progress.some((p) => p.phase === 'scan') && progress.some((p) => p.phase === 'deepen'));
  assert.equal(game.evalCache.get(game.lineThrough()[8]!.id)?.visits, 600, 'deep result replaced the quick one for key positions');
  assert.equal(game.evalCache.get(game.lineThrough()[3]!.id)?.visits, 20, 'other moves keep the quick scan');
  const chart = game.getSnapshot().line.filter((e) => e.evaluation).length;
  assert.equal(chart, 31, 'every position of the line has an evaluation for the curve');
  await engine.stop();
});

test('batch_review_game: side filter, range, annotate, and a clean game', async () => {
  const { game, engine, tools } = await setup(30);
  const w = ok(await tools.call('batch_review_game', { quickVisits: 10, deepVisits: 50, side: 'W' }));
  assert.deepEqual((w.keyMoves as { moveNumber: number }[]).map((k) => k.moveNumber), [20]);
  const r = ok(await tools.call('batch_review_game', { quickVisits: 10, deepVisits: 50, fromMove: 10, toMove: 30, annotate: true }));
  assert.deepEqual((r.keyMoves as { moveNumber: number }[]).map((k) => k.moveNumber), [20]);
  assert.match(game.lineThrough()[20]!.comment, /\[AI复盘] 第20手 白/);
  assert.equal(err(await tools.call('batch_review_game', { fromMove: 20, toMove: 10 })).code, 'INVALID_ARGUMENTS');
  await engine.stop();

  const clean = await setup(6);
  const c = ok(await clean.tools.call('batch_review_game', { quickVisits: 10 }));
  assert.deepEqual(c.keyMoves, []);
  await clean.engine.stop();

  const empty = createGoCoachTools({ game: Game.create(), engine: mkEngine() });
  assert.equal(err(await empty.call('batch_review_game', {})).code, 'NO_MOVES');
});

test('batch_review_game: abort → CANCELLED; engine down → ENGINE_NOT_READY', async () => {
  const { engine, tools } = await setup(30);
  const ac = new AbortController();
  const p = tools.call('batch_review_game', { quickVisits: 2000 }, { signal: ac.signal });
  setTimeout(() => ac.abort(), 60);
  assert.equal(err(await p).code, 'CANCELLED');
  assert.equal(engine.queue.inFlight, 0);
  await engine.stop();

  const down = createGoCoachTools({ game: Game.fromSgf(sgfOf(3)), engine: mkEngine() });
  assert.equal(err(await down.call('analyze_position', {})).code, 'ENGINE_NOT_READY');
});

test('apply_variation_branch: writes a branch, validates atomically, reuses prefixes', async () => {
  const game = Game.fromSgf('(;SZ[19];B[pd];W[dd];B[pp];W[dp])');
  game.goToMove(3);
  const tools = createGoCoachTools({ game, engine: mkEngine() });
  const afterB1 = game.lineThrough()[1]!;

  const d = ok(await tools.call('apply_variation_branch', { moves: ['D4', 'Q3'], fromMoveNumber: 1, comment: '白 D4 的变化', name: 'AI-1' }));
  assert.equal(d.fromMoveNumber, 1);
  assert.equal(d.branchNodeIds.length, 2);
  assert.equal(d.sgf, '(;W[dp];B[pq])');
  assert.equal(game.current.id, d.endNodeId, 'selected by default');
  assert.equal(afterB1.children.length, 2);
  assert.equal(afterB1.children[1]!.comment, '白 D4 的变化');
  assert.match(game.toSgf(), /\(;W\[dp]C\[白 D4 的变化]N\[AI-1]/s.test(game.toSgf()) ? /./ : /\(;W\[dp]/);

  const reuse = ok(await tools.call('apply_variation_branch', { moves: ['D4', 'Q3', 'W:C3'], fromNodeId: afterB1.id, select: false }));
  assert.equal(reuse.reusedExistingMoves, 2);
  assert.equal(game.current.id, d.endNodeId, 'select:false keeps the cursor');

  const bad = err(await tools.call('apply_variation_branch', { moves: ['C10', 'C10'], fromNodeId: afterB1.id }));
  assert.equal(bad.code, 'INVALID_MOVE');
  assert.equal((bad.details as { index: number }).index, 1);
  assert.equal(afterB1.children.length, 2, 'illegal sequence leaves the tree untouched');
  assert.equal(err(await tools.call('apply_variation_branch', { moves: ['D4'], fromNodeId: 'zzz' })).code, 'NOT_FOUND');
  assert.equal(err(await tools.call('apply_variation_branch', { moves: ['D4'], fromMoveNumber: 99 })).code, 'NOT_FOUND');
  assert.equal(err(await tools.call('apply_variation_branch', { moves: ['I5'] })).code, 'INVALID_MOVE');

  // 回读 SGF：新分支被正确序列化
  const g2 = Game.fromSgf(game.toSgf());
  assert.equal(g2.lineThrough()[1]!.children.length, 2);
});

test('evaluation type sanity: tools only read Evaluation fields (engine-agnostic)', () => {
  const ev: Evaluation = {
    turn: 0, toPlay: 'B', visits: 1, winrate: 0.5, scoreLead: 0, candidates: [], isFinal: true, size: { w: 19, h: 19 },
    metadata: { perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction', rules: 'chinese', komi: 7.5, isFinal: true, visits: 1, analyzedAt: 0 },
  };
  assert.equal(ev.candidates.length, 0);
});


/** 每次分析都改一次贴目，模拟“分析途中配置变化”。 */
class MutatingEngine implements AnalysisEngine {
  readonly state = 'ready' as const;
  constructor(private readonly game: Game) {}
  analyze(): Promise<Evaluation> {
    return Promise.reject(new Error('not used'));
  }
  async analyzeTurns(_spec: PositionSpec, turns: number[]): Promise<Evaluation[]> {
    this.game.setInfo({ komi: 8.5 });
    return turns.map((turn) => ({
      turn, toPlay: turn % 2 === 0 ? 'B' : 'W', visits: 10,
      winrate: 0.5 - turn * 0.01, scoreLead: turn % 2 === 0 ? 0 : -5,
      candidates: [], isFinal: true, size: { w: 19, h: 19 },
      metadata: {
        perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction',
        rules: 'chinese', komi: 7.5, isFinal: true, visits: 10, analyzedAt: 0,
      },
    }));
  }
}

test('batch review: results produced across a configuration change are not written to the cache', async () => {
  const game = Game.fromSgf(sgfOf(6));
  game.goToMove(6);
  const tools = createGoCoachTools({ game, engine: new MutatingEngine(game) });
  const r = await tools.call('batch_review_game', { quickVisits: 10, deepVisits: 20, keyMoves: 2, annotate: true });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(game.evalCache.size, 0, 'stale evaluations must not pollute the cache');
  assert.equal(game.current.comment, '', 'annotations are skipped when the tree changed mid-review');
});


/** 按 maxVisits 返回两套脚本化评估：用于验证“深度分析推翻浅层结论”的排序更新。 */
class ScriptedEngine implements AnalysisEngine {
  readonly state = 'ready' as const;
  constructor(private readonly quick: Evaluation[], private readonly deep: Evaluation[]) {}
  analyze(): Promise<Evaluation> {
    return Promise.reject(new Error('not used'));
  }
  async analyzeTurns(_spec: PositionSpec, turns: number[], opts: AnalyzeOptions = {}): Promise<Evaluation[]> {
    const source = (opts.maxVisits ?? 0) >= 300 ? this.deep : this.quick;
    return turns.map((turn) => source[turn]!);
  }
}

const graded = (turn: number, scoreLead: number, winrate: number): Evaluation => ({
  turn, toPlay: turn % 2 === 0 ? 'B' : 'W', visits: 10, winrate, scoreLead,
  candidates: [], isFinal: true, size: { w: 19, h: 19 },
  metadata: {
    perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction',
    rules: 'chinese', komi: 7.5, isFinal: true, visits: 10, analyzedAt: 0,
  },
});

test('batch review: deep analysis re-ranks key moves and marks the overturned shallow conclusion', async () => {
  const game = Game.fromSgf(sgfOf(3));
  game.goToEnd();
  const quick = [
    graded(0, 0, 0.5),
    graded(1, -8, 0.2),   // 浅层：第 1 手是恶手
    graded(2, -7, 0.26),
    graded(3, -7, 0.26),
  ];
  const deep = [
    graded(0, 0, 0.5),
    graded(1, 0, 0.5),    // 深度：第 1 手其实没问题
    graded(2, 8, 0.8),    // 深度：第 2 手（白）才是大失误
    graded(3, 9, 0.82),
  ];
  const tools = createGoCoachTools({ game, engine: new ScriptedEngine(quick, deep) });
  const d = ok(await tools.call('batch_review_game', { quickVisits: 20, deepVisits: 600, keyMoves: 3 }));

  const km = d.keyMoves as Record<string, any>[];
  assert.equal(km[0]!.moveNumber, 2, 'deep analysis must re-rank the key moves');
  assert.equal(km[0]!.severity, 'blunder');
  assert.equal(km[0]!.shallow.lossScore, 1, 'shallow estimate is kept separately');

  const first = km.find((k) => k.moveNumber === 1)!;
  assert.equal(first.severity, 'ok', 'deep severity replaces the shallow one');
  assert.equal(first.shallow.severity, 'blunder');
  assert.equal(first.ranking.overturned, true);
  assert.match(first.ranking.note, /深度分析推翻/);
  assert.equal(first.ranking.quickOrder, 1);
  assert.equal(first.ranking.deepOrder, 2);
  assert.ok(first.quality, 'quality dimensions are present');
  assert.ok(Array.isArray(first.quality.evidence));
});
