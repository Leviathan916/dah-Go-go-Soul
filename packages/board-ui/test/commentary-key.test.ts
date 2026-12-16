/**
 * 讲解任务 key 回归（交接问题 3）：自动分析使 analysisRevision 递增后，
 * 切 Tab（卸载→重挂载）不得丢失整盘问题手结果；
 * 基于旧 revision 的结果应显示「基于旧分析」提示，而不是清空。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { CommentaryPanel } from '../../../plugin-ui/src/commentary-panel';

function installDom(): JSDOM {
  const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', { pretendToBeVisual: true });
  const g = globalThis as unknown as Record<string, unknown>;
  for (const [k, v] of [
    ['window', dom.window],
    ['document', dom.window.document],
    ['HTMLElement', dom.window.HTMLElement],
    ['Element', dom.window.Element],
    ['Node', dom.window.Node],
    ['IS_REACT_ACT_ENVIRONMENT', true],
  ] as const) {
    try { Object.defineProperty(g, k, { value: v, writable: true, configurable: true }); } catch { /* ignore */ }
  }
  return dom;
}

const explainItem = {
  task: {
    schemaVersion: 1,
    evidence: {
      schemaVersion: 1, gameId: 'g1', nodeId: 'n16', gameRevision: 1, analysisRevision: 1,
      boardSize: { w: 19, h: 19 }, moveNumber: 16, player: 'B', actualMoveGtp: 'D3',
      recommendedMoveGtp: null, candidates: [], limitations: [],
    },
    topic: 'MISTAKE', severity: 'BLUNDER', facts: ['测试事实'], inferences: [],
    strategicNotes: [], confidence: 'INSUFFICIENT_EVIDENCE', limitations: [], openQuestions: [],
  },
  validation: { valid: true, violations: [] },
};

const report = {
  gameId: 'g1', configHash: 'h', rules: 'chinese', komi: 7.5, boardSize: { w: 19, h: 19 },
  phases: { openingEnd: 50, endgameStart: 150 },
  byPhase: { all: { black: { validMoves: 15 }, white: { validMoves: 15 }, blunders: [] } },
  timeline: [],
  provenance: { evaluatedAt: 1, totalMoves: 30, movesNeedingAllowMoves: [], sameRootEnforced: true },
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('CommentaryPanel: revision 变化后重挂载，整盘结果保留并标注基于旧分析', async () => {
  const dom = installDom();
  const app = dom.window.document.getElementById('app') as HTMLElement;
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const onCall = async (type: string): Promise<unknown> => {
    if (type === 'commentaryExplainGame') return { moves: [explainItem] };
    return {};
  };
  const props = (revision: number) => ({
    React, h: React.createElement,
    currentNodeId: 'n3', lastNodeId: 'n30', currentTurn: 3,
    currentRevision: revision, docEpoch: 0,
    report: { report } as never,
    onJumpToTurn: () => {}, onCall,
  });

  let root = createRoot(app);
  try {
    await act(async () => { root.render(createElement(CommentaryPanel as never, props(1))); });
    const btn = [...app.querySelectorAll('button')].find((b) => b.textContent === '查看全局问题手') as HTMLButtonElement;
    assert.ok(btn, '查看全局问题手按钮存在');
    await act(async () => { btn.click(); await sleep(60); });
    assert.match(app.textContent ?? '', /分析全局问题手 · 1 手/);
    assert.match(app.textContent ?? '', /第 16 手/);

    // 模拟切 Tab：卸载 → 自动分析把 revision 推到 2 → 重挂载
    await act(async () => { root.unmount(); });
    root = createRoot(app);
    await act(async () => { root.render(createElement(CommentaryPanel as never, props(2))); await sleep(60); });

    assert.match(app.textContent ?? '', /第 16 手/, 'revision 变化后整盘结果必须保留');
    assert.match(app.textContent ?? '', /基于旧分析/, '过期结果应标注基于旧分析而不是清空');
  } finally {
    await act(async () => { root.unmount(); });
    dom.window.close();
  }
});
