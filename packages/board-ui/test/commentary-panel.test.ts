import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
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

const makeExplainItem = (opts: { nodeId: string; moveNumber: number; player: 'B' | 'W'; severity: 'BLUNDER' | 'MISTAKE' | 'INACCURACY'; hasPv: boolean }) => ({
  task: {
    schemaVersion: 1,
    evidence: {
      schemaVersion: 1,
      gameId: 'g1',
      nodeId: opts.nodeId,
      gameRevision: 1,
      analysisRevision: 1,
      boardSize: { w: 19, h: 19 },
      moveNumber: opts.moveNumber,
      player: opts.player,
      actualMoveGtp: 'D3',
      recommendedMoveGtp: opts.hasPv ? 'Q16' : null,
      candidates: opts.hasPv ? [{ gtp: 'Q16', winrateBlack: 0.55, scoreLeadBlack: 1.5, visits: 100, pv: ['Q16', 'D4'] }] : [],
      limitations: [],
    },
    topic: 'MISTAKE',
    severity: opts.severity,
    facts: ['测试事实'],
    inferences: [],
    strategicNotes: [],
    confidence: opts.hasPv ? 'HIGH' : 'INSUFFICIENT_EVIDENCE',
    limitations: [],
    openQuestions: [],
  },
  validation: { valid: true, violations: [] },
});

test('CommentaryPanel: 问题手更名、黑白方前缀、严重度颜色及无 PV 禁用', async () => {
  const dom = installDom();
  const app = dom.window.document.getElementById('app') as HTMLElement;
  const React = await import('react');
  const root = createRoot(app);

  const mockMoves = [
    makeExplainItem({ nodeId: 'n16', moveNumber: 16, player: 'B', severity: 'BLUNDER', hasPv: false }),
    makeExplainItem({ nodeId: 'n22', moveNumber: 22, player: 'W', severity: 'MISTAKE', hasPv: true }),
    makeExplainItem({ nodeId: 'n30', moveNumber: 30, player: 'B', severity: 'INACCURACY', hasPv: true }),
  ];

  const report = {
    gameId: 'g1', configHash: 'h', rules: 'chinese', komi: 7.5, boardSize: { w: 19, h: 19 },
    phases: { openingEnd: 50, endgameStart: 150 },
    byPhase: {
      all: { black: { validMoves: 15 }, white: { validMoves: 15 }, blunders: [] },
    },
    timeline: [],
    provenance: { evaluatedAt: 1, totalMoves: 30, movesNeedingAllowMoves: [], sameRootEnforced: true },
  };

  try {
    await act(async () => {
      root.render(createElement(CommentaryPanel as never, {
        React,
        h: React.createElement,
        currentNodeId: 'n3',
        lastNodeId: 'n30',
        currentTurn: 3,
        currentRevision: 1,
        report: { report } as never,
        onJumpToTurn: () => {},
        onCall: async (type: string) => {
          if (type === 'commentaryExplainGame') return { moves: mockMoves };
          return {};
        },
      }));
    });

    const gameBtn = Array.from(app.querySelectorAll('button')).find((b) => b.textContent === '查看全局问题手');
    assert.ok(gameBtn, '按钮已更名为「查看全局问题手」');

    await act(async () => { gameBtn!.click(); });

    assert.match(app.textContent ?? '', /分析全局问题手/);
    assert.match(app.textContent ?? '', /黑方：第 16 手，基于 KataGo 算法标记为恶手/);
    assert.match(app.textContent ?? '', /白方：第 22 手，基于 KataGo 算法标记为俗手/);
    assert.match(app.textContent ?? '', /黑方：第 30 手，基于 KataGo 算法标记为疑问手/);

    const html = app.innerHTML;
    assert.match(html, /#ef4444|rgb\(239,\s*68,\s*68\)/, '恶手红色');
    assert.match(html, /#eab308|rgb\(234,\s*179,\s*8\)/, '俗手黄色');
    assert.match(html, /#f97316|rgb\(249,\s*115,\s*22\)/, '疑问手橙色');

    // 点进无 PV 的第 16 手
    const item16 = Array.from(app.querySelectorAll('button')).find((b) => b.textContent?.includes('第 16 手'));
    assert.ok(item16);
    await act(async () => { item16!.click(); });

    const pvBtn = Array.from(app.querySelectorAll('button')).find((b) => b.textContent === '看 AI 变化') as HTMLButtonElement | undefined;
    const applyBtn = Array.from(app.querySelectorAll('button')).find((b) => b.textContent === '写入变化树') as HTMLButtonElement | undefined;
    assert.equal(pvBtn?.disabled, true, '无 PV 时禁用「看 AI 变化」');
    assert.equal(applyBtn?.disabled, true, '无 PV 时禁用「写入变化树」');
  } finally {
    await act(async () => { root.unmount(); });
    dom.window.close();
  }
});
