import { gtpToPoint } from '@gosoul/core';
import type { AnalysisEvidence, ConfidenceLevel } from './types';

export interface StrategicAnalysis {
  notes: string[];
  limitations: string[];
  confidence: ConfidenceLevel;
}

/**
 * 只根据 evidence 中真实存在的 ownership / 候选差异说客观话。
 * 没有 ownership 时不做“厚薄/死活/外势”结论。
 */
export function analyzeStrategicContext(evidence: AnalysisEvidence): StrategicAnalysis {
  const notes: string[] = [];
  const limitations = [...evidence.limitations];

  if (evidence.ownershipSummary) {
    const { localShift, globalBalance } = evidence.ownershipSummary;
    notes.push(`局部归属变化 ${localShift >= 0 ? '+' : ''}${localShift.toFixed(3)}（正=更偏黑）。`);
    notes.push(`全局归属均值变化 ${globalBalance >= 0 ? '+' : ''}${globalBalance.toFixed(3)}（正=更偏黑）。`);
    notes.push('以上是 ownership 数值变化，不等于“实地/外势”或“厚薄”结论。');
  } else {
    limitations.push('未含 ownership，无法计算局部/全局领地变化；只保留候选对比。');
  }

  const before = evidence.before;
  if (before && before.candidates.length >= 2) {
    const a = before.candidates[0]!;
    const b = before.candidates[1]!;
    const gap = Math.abs(a.scoreLeadBlack - b.scoreLeadBlack);
    notes.push(`前二候选目差差 ${gap.toFixed(1)} 目（${a.gtp} / ${b.gtp}）。`);
  }

  // 绝不能仅凭 ownership 或目差判断死活。
  const actual = gtpToPoint(evidence.actualMoveGtp, evidence.before
    ? { w: Math.round(Math.sqrt(evidence.before.ownership?.length ?? 0)), h: Math.round(Math.sqrt(evidence.before.ownership?.length ?? 0)) }
    : { w: 19, h: 19 });
  if (actual === undefined) limitations.push('实战着法坐标无法解析，战略对照仅限候选数据。');

  return {
    notes,
    limitations,
    confidence: evidence.ownershipSummary ? 'MEDIUM' : 'LOW',
  };
}
