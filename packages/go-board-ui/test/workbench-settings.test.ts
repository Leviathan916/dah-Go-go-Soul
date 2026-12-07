import test from 'node:test';
import assert from 'node:assert/strict';

import { liveViewModel } from '../src/index';
import type { Evaluation } from '@dsh-go/go-core';

function evaluation(over: Partial<Evaluation> = {}): Evaluation {
  return {
    turn: 3, toPlay: 'B', visits: 200, winrate: 0.578, scoreLead: 3.2, candidates: [], ownership: undefined, isFinal: true,
    size: { w: 19, h: 19 },
    metadata: { perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction', rules: 'chinese', komi: 7.5, isFinal: true, visits: 200, analyzedAt: 0 },
    ...over,
  };
}

const live = { maxVisits: 200, topN: 8, includeOwnership: true, partialEverySec: 0.5, debounceMs: 120 };

test('live: 搜索中 / 已完成 有明确区分', () => {
  const searching = liveViewModel({ mode: 'review', evaluation: evaluation({ isFinal: false }), lastEval: undefined, revision: 0, engineState: 'ready', live });
  assert.equal(searching.status, 'searching');
  assert.equal(searching.badge, '搜索中…');
  assert.equal(searching.winratePct, '57.8%');
  assert.equal(searching.scoreText, '黑+3.2');
  assert.equal(searching.visitsText, '200 / 200');

  const final = liveViewModel({ mode: 'review', evaluation: evaluation(), lastEval: undefined, revision: 0, engineState: 'ready', live });
  assert.equal(final.status, 'final');
  assert.equal(final.badge, '已完成');
  assert.equal(final.stale, false);
});

test('live: 规则变更后旧评估标为 stale，数值保留但明确提示', () => {
  const stale = liveViewModel({
    mode: 'review', evaluation: undefined, lastEval: { evaluation: evaluation(), revision: 1 }, revision: 2, engineState: 'ready', live,
  });
  assert.equal(stale.status, 'stale');
  assert.equal(stale.badge, '旧数据 / 待更新');
  assert.equal(stale.stale, true);
  assert.match(stale.hint ?? '', /等待新结果覆盖/);
  assert.equal(stale.winratePct, '57.8%', '旧数值仍显示，但带 stale 标记');
});

test('live: 引擎断开时已有评估也标 stale', () => {
  const stale = liveViewModel({
    mode: 'review', evaluation: evaluation(), lastEval: undefined, revision: 0, engineState: 'stopped', live,
  });
  assert.equal(stale.status, 'stale');
  assert.equal(stale.badge, '旧数据 / 待更新');
});

test('live: 打谱模式隐藏实时分析，不泄露胜率', () => {
  const hidden = liveViewModel({ mode: 'kifu', evaluation: evaluation(), lastEval: undefined, revision: 0, engineState: 'ready', live });
  assert.equal(hidden.hidden, true);
  assert.equal(hidden.winratePct, null);
  assert.equal(hidden.badge, '');
});

test('live: 无评估时给出启动/分析提示，不伪造数字', () => {
  const none = liveViewModel({ mode: 'review', evaluation: undefined, lastEval: undefined, revision: 0, engineState: 'ready', live });
  assert.equal(none.status, 'none');
  assert.equal(none.winratePct, null);
  assert.equal(none.badge, '暂无评估');
  assert.match(none.hint ?? '', /分析当前局面/);

  const stopped = liveViewModel({ mode: 'review', evaluation: undefined, lastEval: undefined, revision: 0, engineState: 'stopped', live });
  assert.match(stopped.hint ?? '', /先启动引擎/);
});

test('live: 队列数量来自宿主状态', () => {
  const vm = liveViewModel({
    mode: 'review', evaluation: evaluation({ isFinal: false }), lastEval: undefined, revision: 0, engineState: 'ready', live,
    queue: { pending: 2, inFlight: 1, delayed: 0 },
  });
  assert.equal(vm.queueText, '排队 2 · 计算中 1');
});
