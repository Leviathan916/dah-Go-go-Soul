import type { Color } from '@gosoul/core';
import type { AgreementMetrics, AgreementStreak, MoveTimelinePoint } from './types';

function extractStreaks(points: MoveTimelinePoint[], color: Color, kind: 'top1' | 'good', minLength = 3): AgreementStreak[] {
  const streaks: AgreementStreak[] = [];
  let startTurn = -1;
  let endTurn = -1;
  let len = 0;

  const flush = () => {
    if (len >= minLength) {
      streaks.push({ color, kind, startTurn, endTurn, length: len });
    }
    startTurn = -1;
    endTurn = -1;
    len = 0;
  };

  for (const pt of points) {
    if (pt.color !== color) continue;
    if (pt.tier === 'uncertain') {
      flush();
      continue;
    }
    const hit = kind === 'top1' ? pt.isTop1 : pt.isGoodOrBetter;
    if (hit) {
      if (len === 0) startTurn = pt.turn;
      endTurn = pt.turn;
      len++;
    } else {
      flush();
    }
  }
  flush();
  return streaks;
}

/**
 * 计算 AI 吻合度（严格区分一选、前五与好手率）：
 * - R1 = N_Top1 / N_Valid
 * - R5 = N_Top5 / N_Valid
 * - Rg = (N_Best + N_Good) / N_Valid
 * 连续命中光带仅作客观统计，不作任何作弊结论。
 */
export function computeAgreementMetrics(points: MoveTimelinePoint[], color: Color): AgreementMetrics {
  let validMoves = 0;
  let top1Count = 0;
  let top5Count = 0;
  let goodOrBetterCount = 0;

  for (const pt of points) {
    if (pt.color !== color) continue;
    if (pt.tier === 'uncertain') continue;
    validMoves++;
    if (pt.isTop1) top1Count++;
    if (pt.isTop5) top5Count++;
    if (pt.isGoodOrBetter) goodOrBetterCount++;
  }

  const streaks = [
    ...extractStreaks(points, color, 'top1', 3),
    ...extractStreaks(points, color, 'good', 4),
  ];

  return {
    validMoves,
    top1Count,
    top5Count,
    goodOrBetterCount,
    top1Rate: validMoves > 0 ? top1Count / validMoves : 0,
    top5Rate: validMoves > 0 ? top5Count / validMoves : 0,
    goodRate: validMoves > 0 ? goodOrBetterCount / validMoves : 0,
    streaks,
  };
}
