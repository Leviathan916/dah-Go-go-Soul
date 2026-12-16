/**
 * 棋盘视图分层回归（延迟优化 5b）：局面更新（落子/候选/领地变化）时
 * SVG 根与静态层（网格/坐标/星位）保持节点身份，只更新动态层；
 * 静态属性（尺寸/坐标开关/uid）变化时才整体重建。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { BoardView, type BoardViewState } from '../src/index';

const size9 = { w: 9, h: 9 };
const grid = () => Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => null as 'B' | 'W' | null));
const zeros = () => Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => 0));

function state(over: Partial<BoardViewState> = {}): BoardViewState {
  const board = grid();
  board[4]![4] = 'B'; board[2]![2] = 'W';
  const moveOrder = zeros();
  moveOrder[4]![4] = 1; moveOrder[2]![2] = 2;
  return {
    size: size9, board, moveOrder, lastMove: { color: 'W', point: { x: 2, y: 2 } }, koPoint: null, nextPlayer: 'B', markers: [],
    candidates: [], candidatesToPlay: 'B', showMoveNumbers: 'off', lastN: 8, showCoords: true, perspective: 'black', interactive: true, uid: 't1', ...over,
  };
}

function makeEl(): { el: HTMLElement; dom: JSDOM } {
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  return { el: dom.window.document.createElement('div'), dom };
}

test('BoardView: 局面更新时 SVG 根与静态网格保持节点身份，只改动态层', () => {
  const { el, dom } = makeEl();
  const view = new BoardView(el);
  try {
    view.update(state());
    const svg = el.querySelector('svg.gb');
    const gridNode = el.querySelector('.gb-grid');
    const coordsNode = el.querySelector('.gb-coords');
    const stonesBefore = el.querySelector('.gb-layer-stones')!.innerHTML;
    assert.ok(svg && gridNode && coordsNode);

    const next = state();
    next.board[0]![0] = 'B';
    view.update(next);

    assert.equal(el.querySelector('svg.gb'), svg, 'SVG 根节点不应重建');
    assert.equal(el.querySelector('.gb-grid'), gridNode, '静态网格不应重建');
    assert.equal(el.querySelector('.gb-coords'), coordsNode, '坐标层不应重建');
    assert.notEqual(el.querySelector('.gb-layer-stones')!.innerHTML, stonesBefore, '棋子层必须更新');
    assert.equal(el.querySelectorAll('.gb-stone').length, 3, '新棋子已渲染');
  } finally {
    view.destroy();
    dom.window.close();
  }
});

test('BoardView: 静态属性变化（坐标开关）时整体重建', () => {
  const { el, dom } = makeEl();
  const view = new BoardView(el);
  try {
    view.update(state());
    const svg = el.querySelector('svg.gb');
    view.update(state({ showCoords: false }));
    assert.notEqual(el.querySelector('svg.gb'), svg, '静态变化应整体重建');
    assert.equal(el.querySelector('.gb-coords')!.innerHTML, '', '坐标已关闭');
  } finally {
    view.destroy();
    dom.window.close();
  }
});
