import { gtpToPoint } from '@gosoul/core';
import type { AnalysisEvidence, ConfidenceLevel } from './types';

export interface StrategicAnalysis {
  notes: string[];
  limitations: string[];
  confidence: ConfidenceLevel;
}

/**
 * 将领地归属与候选差异翻译为棋友能理解的客观战略说明，避免输出原始浮点小数或调试术语。
 */
export function analyzeStrategicContext(evidence: AnalysisEvidence): StrategicAnalysis {
  const notes: string[] = [];
  const limitations = [...evidence.limitations];

  if (evidence.ownershipSummary) {
    const { localShift } = evidence.ownershipSummary;
    const towardPlayer = evidence.player === 'B' ? localShift : -localShift;
    if (towardPlayer >= 0.08) {
      notes.push('局部实地归属明显向行棋方巩固。');
    } else if (towardPlayer <= -0.08) {
      notes.push('局部归属向对方倾斜，此处可能留有薄味或被利用空间。');
    } else {
      notes.push('局部领地归属变化不大，主要影响全局方向与后续选择。');
    }
  } else {
    limitations.push('未含领地归属数据，战略对比仅基于候选变化。');
  }

  const before = evidence.before;
  if (before && before.candidates.length >= 2) {
    const a = before.candidates[0]!;
    const b = before.candidates[1]!;
    const gap = Math.abs(a.scoreLeadBlack - b.scoreLeadBlack);
    if (gap <= 0.8) {
      notes.push(`前两选（${a.gtp} 与 ${b.gtp}）目差仅差 ${gap.toFixed(1)} 目，均为可行下法。`);
    } else {
      notes.push(`一选 ${a.gtp} 明显优于次选 ${b.gtp}（约差 ${gap.toFixed(1)} 目）。`);
    }
  }

  const boardSize = (evidence as { boardSize?: { w: number; h: number } }).boardSize ?? { w: 19, h: 19 };
  const actual = gtpToPoint(evidence.actualMoveGtp, boardSize);
  if (actual === undefined) limitations.push('实战着法坐标无法解析，战略对照仅限候选数据。');

  return {
    notes,
    limitations,
    confidence: evidence.ownershipSummary ? 'MEDIUM' : 'LOW',
  };
}
