import {
  STANDARD_DISCLAIMER,
  type AnalysisEvidence,
  type CommentaryTask,
  type ConfidenceLevel,
} from './types';
import type { MoveIssueResult } from './classifier';
import type { StrategicAnalysis } from './strategic';

const unique = (xs: string[]): string[] => [...new Set(xs.filter(Boolean))];

const joinCandidates = (evidence: AnalysisEvidence): string => {
  if (evidence.candidates.length === 0) return '无候选数据';
  return evidence.candidates.slice(0, 3).map((c) => {
    const pv = c.pv.length > 1 ? `，PV ${c.pv.slice(1, 4).join(' → ')}` : '';
    return `${c.gtp}（黑胜率 ${(c.winrateBlack * 100).toFixed(1)}%，目差 ${c.scoreLeadBlack.toFixed(1)}，${c.visits} visits${pv}）`;
  }).join('；');
};

/**
 * 无 LLM 也能工作的确定性任务。
 * facts 只写证据里真实存在的数据；inferences 必须能从 facts/候选复述。
 */
export function buildCommentaryTask(
  evidence: AnalysisEvidence,
  issue: MoveIssueResult,
  strategic: StrategicAnalysis,
): CommentaryTask {
  const facts: string[] = [
    `第 ${evidence.moveNumber} 手，${evidence.player === 'B' ? '黑' : '白'}方实战 ${evidence.actualMoveGtp}。`,
  ];

  if (evidence.before) {
    facts.push(`落子前评估：黑胜率 ${(evidence.before.winrateBlack * 100).toFixed(1)}%、目差 ${evidence.before.scoreLeadBlack.toFixed(1)}、${evidence.before.visits} visits。`);
    facts.push(`落子前候选：${joinCandidates(evidence)}。`);
  } else {
    facts.push('缺少落子前评估，不能给出同根候选对比。');
  }
  if (evidence.after) {
    facts.push(`落子后评估：黑胜率 ${(evidence.after.winrateBlack * 100).toFixed(1)}%、目差 ${evidence.after.scoreLeadBlack.toFixed(1)}、${evidence.after.visits} visits。`);
  }
  if (evidence.recommendedMoveGtp) facts.push(`一选推荐：${evidence.recommendedMoveGtp}。`);

  const limitations = unique([
    ...evidence.limitations,
    ...issue.limitations,
    ...strategic.limitations,
    STANDARD_DISCLAIMER,
  ]);



  let confidence: ConfidenceLevel = issue.confidence;
  if (!evidence.before || !evidence.after) confidence = 'INSUFFICIENT_EVIDENCE';
  if (limitations.some((x) => x.includes('缺少落子前') || x.includes('缺少落子后')) && confidence === 'HIGH') {
    confidence = 'MEDIUM';
  }

  const inferences: string[] = [];
  if (confidence !== 'INSUFFICIENT_EVIDENCE' && issue.scoreLoss !== null && issue.winrateLoss !== null) {
    inferences.push(`按同一落子前根局面的候选对比，实战着法目差损失约 ${issue.scoreLoss.toFixed(1)} 目、胜率损失约 ${(issue.winrateLoss * 100).toFixed(1)}%。`);
  }
  if (confidence !== 'INSUFFICIENT_EVIDENCE' && (issue.severity === 'MISTAKE' || issue.severity === 'BLUNDER')) {
    inferences.push('损失量级达到失误档；具体是棋形、战术还是战略原因，需要结合候选与 PV 才能进一步判断。');
  }
  if (confidence !== 'INSUFFICIENT_EVIDENCE' && evidence.before && !evidence.candidates.some((c) => c.gtp === evidence.actualMoveGtp)) {
    inferences.push('实战着法没有进入落子前候选列表，不能把它当作“正常损失 0”处理。');
  }

  const openQuestions: string[] = [];
  if (!evidence.ownershipSummary) openQuestions.push('这手棋在领地/厚薄上的客观变化是多少？需要 ownership 才能回答。');
  if (!evidence.before) openQuestions.push('落子前的根局面评估缺失，是否需要定向补算？');
  if (evidence.actualMoveGtp !== evidence.recommendedMoveGtp && evidence.recommendedMoveGtp) {
    openQuestions.push(`一选 ${evidence.recommendedMoveGtp} 的后续变化是否优于实战？`);
  }

  return {
    schemaVersion: 1,
    evidence,
    topic: issue.topic,
    severity: issue.severity,
    facts: unique(facts),
    inferences: unique(inferences),
    strategicNotes: unique(strategic.notes),
    confidence,
    limitations,
    openQuestions,
  };
}

/** 把结构化任务压成方便 LLM/UI 的文本；不添加未在 task 中的数据。 */
export function commentaryTaskToText(task: CommentaryTask): string {
  return [
    `【事实】\n${task.facts.map((x) => `- ${x}`).join('\n')}`,
    `【推论】\n${task.inferences.map((x) => `- ${x}`).join('\n') || '- 无可追溯推论。'}`,
    `【战略对照】\n${task.strategicNotes.map((x) => `- ${x}`).join('\n') || '- 无。'}`,
    `【局限】\n${task.limitations.map((x) => `- ${x}`).join('\n')}`,
  ].join('\n\n');
}
