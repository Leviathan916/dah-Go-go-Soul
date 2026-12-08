import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNaturalCommentaryPrompt,
  detectCommentaryIntent,
  getDepthProfile,
  renderNaturalFallback,
  validateNaturalStyle,
} from '../src/language/index';
import type { CommentaryTask } from '../src/types';

function sampleTask(insufficient = false): CommentaryTask {
  return {
    schemaVersion: 1,
    topic: 'OPENING',
    severity: insufficient ? 'INFO' : 'INACCURACY',
    confidence: insufficient ? 'INSUFFICIENT_EVIDENCE' : 'HIGH',
    facts: [
      '第 30 手，白方下在左下四线 G4（靠近己方棋子）。',
      'AI 首选推荐右上三线 R17（空旷大场附近）。',
    ],
    inferences: insufficient ? [] : ['实战略微偏缓（约亏 1.6 目），属于细小方向选择差异。'],
    strategicNotes: ['一选 R17 与次选 F4 目差仅差 0.6 目，均为可行下法。'],
    limitations: ['基于 KataGo 搜索估算，仅供参考，不代表绝对结论。'],
    openQuestions: [],
    evidence: {
      schemaVersion: 1,
      gameId: 'g1',
      nodeId: 'n30',
      gameRevision: 1,
      analysisRevision: 1,
      boardSize: { w: 19, h: 19 },
      moveNumber: 30,
      player: 'W',
      actualMoveGtp: 'G4',
      recommendedMoveGtp: insufficient ? null : 'R17',
      ...(insufficient
        ? {}
        : {
            before: {
              winrateBlack: 0.583,
              scoreLeadBlack: 4.1,
              visits: 202,
              rules: 'chinese',
              komi: 7.5,
              candidates: [
                { gtp: 'R17', winrateBlack: 0.577, scoreLeadBlack: 3.7, visits: 54, pv: ['R17', 'R16', 'Q17', 'P16'] },
                { gtp: 'G4', winrateBlack: 0.605, scoreLeadBlack: 5.3, visits: 26, pv: ['G4', 'G3', 'R17'] },
              ],
            },
            after: {
              winrateBlack: 0.604,
              scoreLeadBlack: 5.3,
              visits: 202,
              rules: 'chinese',
              komi: 7.5,
              candidates: [{ gtp: 'R17', winrateBlack: 0.604, scoreLeadBlack: 5.3, visits: 50, pv: ['R17'] }],
            },
          }),
      candidates: insufficient
        ? []
        : [
            { gtp: 'R17', winrateBlack: 0.577, scoreLeadBlack: 3.7, visits: 54, pv: ['R17', 'R16', 'Q17', 'P16'] },
            { gtp: 'F4', winrateBlack: 0.586, scoreLeadBlack: 4.3, visits: 29, pv: ['F4', 'E4', 'R17'] },
          ],
      boardContext: {
        actualRegion: '左下四线',
        actualContext: '靠近己方棋子（拆边/补强/围空）',
        recommendedRegion: '右上三线',
        recommendedContext: '空旷大场附近',
      },
      limitations: [],
    } as CommentaryTask['evidence'],
  };
}

test('detectCommentaryIntent adapts to user questions and board context', () => {
  const task = sampleTask();
  assert.equal(detectCommentaryIntent({ task, question: '如果对方反击成立吗？' }), 'variation_check');
  assert.equal(detectCommentaryIntent({ task, question: '为什么推荐右上角 R17？' }), 'why_recommended');
  assert.equal(detectCommentaryIntent({ task, question: '后续怎么接？' }), 'follow_up_pv');
  assert.equal(detectCommentaryIntent({ task }), 'direction_shape');
});

test('depth profiles preserve facts while adapting explanation style', () => {
  const b = getDepthProfile('beginner');
  const d = getDepthProfile('amateur_dan');
  const a = getDepthProfile('advanced');
  assert.notEqual(b.styleGuide, d.styleGuide);
  assert.notEqual(d.styleGuide, a.styleGuide);
});

test('validateNaturalStyle flags robotic templates and raw engine jargon', () => {
  const bad = validateNaturalStyle('从数据可以看出，此手导致胜率下降 4.2%，local 归属变化为 -0.101，202 visits。');
  assert.equal(bad.ok, false);
  assert.equal(bad.shouldRetry, true);
  assert.ok(bad.issues.length >= 3);

  const good = validateNaturalStyle('白方这手下在左下巩固阵地，思路稳健但略偏缓，被黑棋抢到右上角大场后有些吃亏。');
  assert.equal(good.ok, true);
});

test('renderNaturalFallback avoids robotic jargon and respects insufficient evidence', () => {
  const out = renderNaturalFallback(sampleTask(), 'amateur_dan');
  assert.ok(!out.observation.includes('visits'));
  assert.ok(!out.reasoning.includes('ownership'));
  assert.ok(out.metricsFooter.includes('白方胜率 41.7% → 39.6%'));

  const lack = renderNaturalFallback(sampleTask(true), 'beginner');
  assert.ok(lack.reasoning.includes('缺少足够的引擎评估'));

  const prompt = buildNaturalCommentaryPrompt({ task: sampleTask(), depth: 'beginner' });
  assert.ok(prompt.system.includes('入门'));
  assert.ok(prompt.system.includes('禁止机械模板句式'));
});
