import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, gtpToPoint, type Candidate, type Evaluation, type LineEntry } from '@gosoul/core';
import {
  KifuGuessSession, MODE_BEHAVIOR, candidateListHtml, candidateViews, chartModel, keyMoveListHtml, lossToColor,
  renderBoardSvg, renderChartSvg, renderPvOverlay, variationListHtml, xToIndex,
  type BoardViewState,
} from '../src/index';

const size9 = { w: 9, h: 9 };
const grid = (size: { w: number; h: number }) => Array.from({ length: size.h }, () => Array.from({ length: size.w }, () => null as 'B' | 'W' | null));
const zeros = (size: { w: number; h: number }) => Array.from({ length: size.h }, () => Array.from({ length: size.w }, () => 0));
const cand = (x: number, y: number, visits: number, scoreLead: number, winrate = 0.5, pv?: Candidate['pv']): Candidate =>
  ({ move: { x, y }, gtp: 'X', order: 0, visits, winrate, scoreLead, prior: 0.1, pv: pv ?? [{ x, y }] });

function state(over: Partial<BoardViewState> = {}): BoardViewState {
  const board = grid(size9);
  board[4]![4] = 'B'; board[2]![2] = 'W';
  const moveOrder = zeros(size9);
  moveOrder[4]![4] = 1; moveOrder[2]![2] = 2;
  return {
    size: size9, board, moveOrder, lastMove: { color: 'W', point: { x: 2, y: 2 } }, koPoint: null, nextPlayer: 'B', markers: [],
    candidates: [], candidatesToPlay: 'B', showMoveNumbers: 'off', lastN: 8, showCoords: true, perspective: 'black', interactive: true, uid: 't1', ...over,
  };
}
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

test('board svg: stones, stars, coordinates, interactive hit areas only on empty points', () => {
  const svg = renderBoardSvg(state());
  assert.equal(count(svg, /class="gb-stone/g), 2);
  assert.equal(count(svg, /class="gb-star"/g), 5, '9×9 has 5 hoshi');
  assert.equal(count(svg, /class="gb-pt"/g), 81 - 2);
  assert.match(svg, /class="gb-wood"[^>]*style="fill:#dcb35c"/, 'wood has inline fallback fill');
  assert.match(svg, /<text x="\d+" y="\d+"[^>]*>J<\/text>/, 'column J exists, I is skipped');
  assert.doesNotMatch(svg, />I<\/text>/);
  assert.equal(count(renderBoardSvg(state({ interactive: false })), /class="gb-pt"/g), 0);
  assert.match(svg, /class="gb-last on-w"/);
  assert.doesNotMatch(svg, /NaN|undefined/);
});

test('board svg: non-square board and 13×13 stars', () => {
  const s = { w: 13, h: 9 };
  const svg = renderBoardSvg(state({ size: s, board: grid(s), moveOrder: zeros(s), lastMove: null }));
  assert.equal(count(svg, /class="gb-star"/g), 0);
  assert.equal(count(svg, /class="gb-pt"/g), 13 * 9);
  const s13 = { w: 13, h: 13 };
  assert.equal(count(renderBoardSvg(state({ size: s13, board: grid(s13), moveOrder: zeros(s13), lastMove: null })), /class="gb-star"/g), 9);
});

test('move numbers: all / last-N / off', () => {
  assert.equal(count(renderBoardSvg(state({ showMoveNumbers: 'all' })), /class="gb-num/g), 2);
  assert.equal(count(renderBoardSvg(state({ showMoveNumbers: 'off' })), /class="gb-num/g), 0);
  const s = state({ showMoveNumbers: 'last', lastN: 1 });
  assert.equal(count(renderBoardSvg(s), /class="gb-num/g), 1, 'only the most recent move is numbered');
});

test('markers render and user-provided labels are XML-escaped', () => {
  const svg = renderBoardSvg(state({ markers: [
    { kind: 'TR', point: { x: 1, y: 1 } }, { kind: 'SQ', point: { x: 2, y: 1 } }, { kind: 'CR', point: { x: 3, y: 1 } }, { kind: 'MA', point: { x: 4, y: 1 } },
    { kind: 'LB', point: { x: 5, y: 1 }, label: '<script>alert(1)</script>' },
  ] }));
  assert.equal(count(svg, /class="gb-mk /g), 4);
  assert.doesNotMatch(svg, /<script>/);
  assert.match(svg, /&lt;sc/);
});

test('candidates: heat circles on empty points with winrate/score labels; PV overlay alternates colours', () => {
  const cands = [cand(3, 3, 100, 2, 0.6, [{ x: 3, y: 3 }, { x: 5, y: 5 }, null, { x: 6, y: 6 }]), cand(6, 6, 20, -3), cand(4, 4, 50, 1)];
  const svg = renderBoardSvg(state({ candidates: cands }));
  assert.equal(count(svg, /data-cand="/g), 2, 'candidate on an occupied point is skipped');
  assert.match(svg, /class="gb-wr"[^>]*>60<\/text>/);
  assert.match(svg, /\+2\.0/);
  assert.match(svg, /class="best"/);
  const pv = renderPvOverlay(state({ candidates: cands }), 0);
  assert.equal(count(pv, /gb-pvstone/g), 3, 'pass in the PV draws no stone');
  assert.ok(pv.indexOf('gb-b') < pv.indexOf('gb-w'), 'first PV stone uses the side to move');
  assert.equal(renderPvOverlay(state({ candidates: cands }), null), '');
  assert.equal(renderPvOverlay(state({ candidates: cands }), 9), '');
});

test('ownership overlay: only meaningful points', () => {
  const own = new Array(81).fill(0); own[0] = 0.9; own[1] = -0.8; own[2] = 0.05;
  const svg = renderBoardSvg(state({ ownership: own }));
  assert.equal(count(svg, /class="gb-own own-b"/g), 1);
  assert.equal(count(svg, /class="gb-own own-w"/g), 1);
});

test('heat: loss → colour ramp is anchored and clamped', () => {
  assert.equal(lossToColor(0), 'rgb(31,165,138)');
  assert.equal(lossToColor(10), 'rgb(210,59,47)');
  assert.equal(lossToColor(99), 'rgb(210,59,47)');
  assert.equal(lossToColor(-3), lossToColor(0));
  assert.notEqual(lossToColor(2), lossToColor(5));
});

test('candidateViews: mover perspective flips winrate for White; loss is mover-relative', () => {
  const cands = [cand(1, 1, 100, -4, 0.3), cand(2, 2, 80, -1, 0.45)]; // 白行棋：黑目差越小对白越差
  const black = candidateViews(cands, 'W', size9, 'black');
  const mover = candidateViews(cands, 'W', size9, 'mover');
  assert.equal(black[0]!.winrateText, '30');
  assert.equal(mover[0]!.winrateText, '70');
  assert.equal(mover[0]!.scoreText, '+4.0');
  assert.equal(black[1]!.loss, 3, 'W loses 3 points by choosing the second move');
  assert.equal(black[0]!.isBest, true);
});

const line = (leads: (number | null)[]): LineEntry[] => leads.map((lead, i) => ({
  id: `n${i}`, move: i === 0 ? null : { color: i % 2 ? 'B' : 'W', point: { x: i, y: 0 } }, moveNumber: i,
  invalid: false,
  evaluation: lead === null ? undefined : ({ turn: i, toPlay: 'B', visits: 10, winrate: 0.5 + lead / 100, scoreLead: lead, candidates: [], isFinal: true, size: size9, metadata: { perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction', rules: 'chinese', komi: 6.5, isFinal: true, visits: 10, analyzedAt: 0 } } as Evaluation),
}));

test('chart: marks mistakes/blunders for the mover, auto score scale, gaps do not break the path', () => {
  const m = chartModel(line([0, 1, 1, -6, -6, null, 0, -1]), 'n3');
  assert.equal(m.current, 3);
  assert.deepEqual(m.marks.map((k) => [k.index, k.severity, k.color]), [[3, 'blunder', 'B']]);
  assert.equal(m.scoreScale, 10);
  const svg = renderChartSvg(m);
  assert.doesNotMatch(svg, /NaN|undefined/);
  assert.equal(count(svg, /class="gc-mark/g), 1);
  assert.ok((svg.match(/class="gc-win" d="([^"]*)"/)![1]!.match(/M/g) ?? []).length >= 2, 'null evaluation starts a new sub-path');
  assert.equal(chartModel(line([0, 40, 45]), 'n0').scoreScale, 50);
  const empty = renderChartSvg(chartModel(line([null, null]), 'n0'));
  assert.doesNotMatch(empty, /NaN/);
  assert.equal(chartModel(line([0, 1]), 'missing').current, 0);
});

test('chart click mapping: x → move index, clamped', () => {
  assert.equal(xToIndex(-100, 101), 0);
  assert.equal(xToIndex(10_000, 101), 100);
  assert.equal(xToIndex(38 + (640 - 76) / 2, 101), 50);
  assert.equal(xToIndex(100, 1), 0);
});

test('kifu guess session: wrong guess stays, right guess advances, AI rank reported, reveal & end', () => {
  const game = Game.fromSgf('(;SZ[19];B[pd];W[dd];B[pp])');
  const s = new KifuGuessSession(game);
  const ev: Evaluation = {
    turn: 0, toPlay: 'B', visits: 100, winrate: 0.5, scoreLead: 0, isFinal: true, size: { w: 19, h: 19 },
    candidates: [cand(3, 15, 80, 0.5), cand(15, 3, 50, 0.2), cand(9, 9, 10, -2)],
    metadata: { perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction', rules: 'chinese', komi: 7.5, isFinal: true, visits: 100, analyzedAt: 0 },
  };
  game.evalCache.set(game.root.id, ev);

  const wrong = s.guess(gtpToPoint('K10', { w: 19, h: 19 })!)!;
  assert.equal(wrong.correct, false);
  assert.equal(wrong.guessAiRank, 3);
  assert.equal(wrong.actualAiRank, 2);
  assert.equal(wrong.guessLoss, 2.5);
  assert.equal(game.getSnapshot().moveNumber, 0, 'wrong guess does not advance');

  const right = s.guess({ x: 15, y: 3 })!;
  assert.equal(right.correct, true);
  assert.equal(game.getSnapshot().moveNumber, 1);
  assert.deepEqual([s.stats.attempts, s.stats.correct, s.stats.streak, s.stats.aiTop3], [2, 1, 1, 2]);

  assert.deepEqual(s.reveal()!.point, { x: 3, y: 3 });
  assert.equal(s.stats.streak, 0);
  assert.equal(s.guess({ x: 15, y: 15 })!.correct, true);
  assert.equal(s.stats.bestStreak, 1);
  assert.equal(s.guess({ x: 0, y: 0 }), null, 'game finished');
  assert.equal(s.reveal(), null);
});

test('mode behaviour table: kifu hides AI, research allows play, review does not', () => {
  assert.equal(MODE_BEHAVIOR.kifu.showCandidates, false);
  assert.equal(MODE_BEHAVIOR.kifu.autoAnalyze, false);
  assert.equal(MODE_BEHAVIOR.research.allowPlay, true);
  assert.equal(MODE_BEHAVIOR.review.allowPlay, false);
  assert.ok(MODE_BEHAVIOR.review.showChart && MODE_BEHAVIOR.research.showChart && !MODE_BEHAVIOR.kifu.showChart);
  // 任务 10：三种模式必须有独立策略
  assert.equal(MODE_BEHAVIOR.review.showReviewPanel, true);
  assert.equal(MODE_BEHAVIOR.research.showReviewPanel, false);
  assert.equal(MODE_BEHAVIOR.research.allowBranchEdit, true);
  assert.equal(MODE_BEHAVIOR.review.allowBranchEdit, false);
  assert.equal(MODE_BEHAVIOR.kifu.hideAiUntilGuess, true);
  assert.equal(MODE_BEHAVIOR.review.hideAiUntilGuess, false);
  assert.equal(MODE_BEHAVIOR.kifu.showCandidates, false);
  assert.equal(MODE_BEHAVIOR.kifu.autoAnalyze, false);
});


test('review/research/kifu HTML fragments: escaping, selection and edit affordances', () => {
  const keys = keyMoveListHtml([
    { moveNumber: 9, color: 'B', severity: 'blunder', lossScore: 7.5, shallowLoss: 6.9, shallowSeverity: 'blunder', recommended: 'Q10' },
    { moveNumber: 20, color: 'W', severity: 'mistake', lossScore: 3.2 },
  ], 0);
  assert.match(keys, /data-act="key" data-index="0"/);
  assert.match(keys, /aria-pressed="true"/);
  assert.match(keys, /第9手 黑 −7.5目/);
  assert.match(keys, /推荐Q10/);

  const evil = keyMoveListHtml([{ moveNumber: 1, color: 'B', severity: 'ok', lossScore: 1, recommended: '<script>' }]);
  assert.doesNotMatch(evil, /<script>/);
  assert.match(evil, /&lt;script&gt;/);

  const candidates = candidateListHtml([
    { gtp: 'D4', winratePct: '62.3', scoreLeadText: 'B+ 3.2', visits: 300 },
    { gtp: 'Q16', winratePct: '58.1', scoreLeadText: 'B+ 1.0', visits: 120 },
  ], 1);
  assert.match(candidates, /data-act="cand" data-index="0"/);
  assert.match(candidates, /aria-pressed="true"/);
  assert.match(candidates, /data-act="cand-next"/);
  assert.match(candidates, /data-act="cand-prev"/);

  const editable = variationListHtml([{ id: 'n5', label: '●D4', name: '主变化' }], true);
  assert.match(editable, /data-act="rename-var" data-node="n5"/);
  assert.match(editable, /data-act="delete-var" data-node="n5"/);
  assert.match(editable, /主变化/);
  const readOnly = variationListHtml([{ id: 'n5', label: '●D4' }], false);
  assert.doesNotMatch(readOnly, /rename-var|delete-var/);
});

test('kifu: feedback is withheld until a guess and tracks the last result', () => {
  const game = Game.fromSgf('(;SZ[19];B[pd];W[dd])');
  const session = new KifuGuessSession(game);
  assert.equal(session.lastResult, null, 'no AI feedback before a guess');
  const wrong = session.guess({ x: 3, y: 3 })!;
  assert.equal(wrong.correct, false);
  assert.equal(session.lastResult, wrong);
  assert.equal(session.stats.attempts, 1);
  session.reset();
  assert.equal(session.lastResult, null);
  assert.equal(session.stats.attempts, 0);
});

test('board svg: dimCandidates applies opacity to candidate layer only when explicitly requested', () => {
  const cands = [cand(3, 3, 120, 1.2, 0.54, [{ x: 3, y: 3 }])];
  const freshSvg = renderBoardSvg(state({ candidates: cands }));
  assert.match(freshSvg, /<g class="gb-layer-cand">/);
  const dimSvg = renderBoardSvg(state({ candidates: cands, dimCandidates: true }));
  assert.match(dimSvg, /<g class="gb-layer-cand" opacity="0\.45">/);
});

test('board svg: hides candidate circles while pvIndex or previewPv is active to avoid overlap', () => {
  const cands = [cand(3, 3, 120, 1.2, 0.54, [{ x: 3, y: 3 }, { x: 4, y: 4 }])];
  const withPvIndex = renderBoardSvg(state({ candidates: cands, pvIndex: 0 }));
  assert.doesNotMatch(withPvIndex, /class="gb-cand"/);
  assert.match(withPvIndex, /class="gb-pvstone/);

  const withPreviewPv = renderBoardSvg(state({ candidates: cands, previewPv: [{ point: { x: 3, y: 3 }, color: 'B', n: 1 }] }));
  assert.doesNotMatch(withPreviewPv, /class="gb-cand"/);
  assert.match(withPreviewPv, /class="gb-pvstone/);
});

test('board svg: hides main-game move numbers and quality ring while PV is active, restores when cancelled', () => {
  const cands = [cand(3, 3, 120, 1.2, 0.54, [{ x: 3, y: 3 }, { x: 4, y: 5 }])];
  const normal = renderBoardSvg(state({ candidates: cands, showMoveNumbers: 'last', qualityColor: '#eab308' }));
  assert.match(normal, />2<\/text>/, '常态显示实战手数 2');
  assert.match(normal, /class="gb-quality"/, '常态显示质量圈');

  const withPv = renderBoardSvg(state({ candidates: cands, showMoveNumbers: 'last', qualityColor: '#eab308', pvIndex: 0 }));
  assert.doesNotMatch(withPv.split('<g class="gb-layer-cand"')[0]!, /class="gb-num/, 'PV 预览时棋盘实战石子不显示手数');
  assert.doesNotMatch(withPv, /class="gb-quality"/, 'PV 预览时隐藏实战质量圈');
  assert.match(withPv, /class="gb-pvstone/);
});
