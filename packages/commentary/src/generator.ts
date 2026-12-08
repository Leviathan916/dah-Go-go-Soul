import {
  STANDARD_DISCLAIMER,
  type AnalysisEvidence,
  type CommentaryTask,
  type ConfidenceLevel,
} from './types';
import type { MoveIssueResult } from './classifier';
import type { StrategicAnalysis } from './strategic';

const unique = (xs: string[]): string[] => [...new Set(xs.filter(Boolean))];

function sideName(player: 'B' | 'W'): string {
  return player === 'B' ? '黑' : '白';
}

function playerWinrate(winrateBlack: number, player: 'B' | 'W'): number {
  return player === 'B' ? winrateBlack : 1 - winrateBlack;
}

function formatLeadForPlayer(scoreLeadBlack: number, player: 'B' | 'W'): string {
  const diff = player === 'B' ? scoreLeadBlack : -scoreLeadBlack;
  const side = sideName(player);
  const opp = player === 'B' ? '白' : '黑';
  if (Math.abs(diff) < 0.2) return '局面基本均势';
  return diff > 0 ? `${side}领先 ${diff.toFixed(1)} 目` : `${opp}领先 ${Math.abs(diff).toFixed(1)} 目`;
}

function joinCandidatesNatural(evidence: AnalysisEvidence): string {
  if (evidence.candidates.length === 0) return '暂无候选数据';
  const side = sideName(evidence.player);
  return evidence.candidates.slice(0, 3).map((c, idx) => {
    const label = idx === 0 ? '一选' : idx === 1 ? '二选' : '三选';
    const wr = (playerWinrate(c.winrateBlack, evidence.player) * 100).toFixed(1);
    const pv = c.pv.length > 1 ? `，后续 ${c.pv.slice(0, 4).join(' → ')}` : '';
    return `${label} ${c.gtp}（${side}胜率 ${wr}%${pv}）`;
  }).join('；');
}

/**
 * 面向棋友的确定性讲解任务生成器：
 * - 自动切换为行棋方视角（白棋落子直接说白方胜率，不用 100% 心算取反）；
 * - 结合盘面区域与周边棋子语境说人话，不把 visits / ownership 原始小数塞进正文。
 */
export function buildCommentaryTask(
  evidence: AnalysisEvidence,
  issue: MoveIssueResult,
  strategic: StrategicAnalysis,
): CommentaryTask {
  const side = sideName(evidence.player);
  const ctx = (evidence as {
    boardContext?: { actualRegion: string; actualContext: string; recommendedRegion?: string; recommendedContext?: string };
  }).boardContext;

  const actualDesc = ctx
    ? `第 ${evidence.moveNumber} 手，${side}方下在${ctx.actualRegion} ${evidence.actualMoveGtp}（${ctx.actualContext}）。`
    : `第 ${evidence.moveNumber} 手，${side}方实战 ${evidence.actualMoveGtp}。`;

  const facts: string[] = [actualDesc];

  if (evidence.before) {
    const wrBefore = (playerWinrate(evidence.before.winrateBlack, evidence.player) * 100).toFixed(1);
    const leadBefore = formatLeadForPlayer(evidence.before.scoreLeadBlack, evidence.player);
    facts.push(`落子前${side}方胜率 ${wrBefore}%（${leadBefore}）。`);
    facts.push(`AI 候选：${joinCandidatesNatural(evidence)}。`);
  } else {
    facts.push('缺少落子前评估，暂无法对比候选变化。');
  }

  if (evidence.after) {
    const wrAfter = (playerWinrate(evidence.after.winrateBlack, evidence.player) * 100).toFixed(1);
    const leadAfter = formatLeadForPlayer(evidence.after.scoreLeadBlack, evidence.player);
    facts.push(`落子后${side}方胜率 ${wrAfter}%（${leadAfter}）。`);
  }

  if (evidence.recommendedMoveGtp && evidence.recommendedMoveGtp !== evidence.actualMoveGtp) {
    const recWhere = ctx?.recommendedRegion ? `${ctx.recommendedRegion} ` : '';
    const recCtx = ctx?.recommendedContext ? `（${ctx.recommendedContext}）` : '';
    facts.push(`AI 首选推荐 ${recWhere}${evidence.recommendedMoveGtp}${recCtx}。`);
  }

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
    if (evidence.actualMoveGtp === evidence.recommendedMoveGtp || issue.scoreLoss < 0.3) {
      inferences.push(`这手棋与 AI 首选几乎一致，方向准确、步调稳健。`);
    } else if (issue.scoreLoss < 2.0) {
      inferences.push(`实战略微偏缓（约亏 ${issue.scoreLoss.toFixed(1)} 目，胜率小幅波动 ${(issue.winrateLoss * 100).toFixed(1)}%），属于细小的方向选择差异。`);
    } else if (issue.scoreLoss < 5.0) {
      inferences.push(`实战存在明显问题（约亏 ${issue.scoreLoss.toFixed(1)} 目，胜率下降 ${(issue.winrateLoss * 100).toFixed(1)}%），建议对照推荐变化重新把握轻重与次序。`);
    } else {
      inferences.push(`这是一步严重失误（约亏 ${issue.scoreLoss.toFixed(1)} 目，胜率大幅下滑 ${(issue.winrateLoss * 100).toFixed(1)}%），直接影响了局部或全局的胜负走向。`);
    }
  }

  const openQuestions: string[] = [];
  if (!evidence.ownershipSummary) openQuestions.push('需要补充领地归属分析以确认厚薄变化。');
  if (!evidence.before) openQuestions.push('落子前评估缺失，建议先做单点补算。');
  if (evidence.actualMoveGtp !== evidence.recommendedMoveGtp && evidence.recommendedMoveGtp) {
    openQuestions.push(`如果改下 ${evidence.recommendedMoveGtp}，后续定型会如何展开？`);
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

/** 构造面向真实棋友的 LLM 提示词：禁止复读 visits / 原始小数 / 工程术语，只用棋理人话讲解。 */
export function buildLlmCommentaryPrompt(task: CommentaryTask): { system: string; prompt: string } {
  const side = sideName(task.evidence.player);
  const system = [
    '你是一位耐心的围棋职业讲解老师，正在为棋友复盘讲解。',
    '必须严格遵守以下要求：',
    `1. 全程以行棋方（${side}方）视角表达胜率与得失，不要让读者自己用 100% 减黑胜率。`,
    '2. 禁止在讲解正文出现“visits”“ownership”“同根局面”“local 归属变化为 -0.101”等工程调试术语或原始小数。',
    '3. 所有坐标、胜率、目差和变化图必须严格来自下方提供的【事实】与【战略对照】，绝不编造新数字或不存在的坐标。',
    '4. 返回 JSON：{"observation": "一句话点出下在哪、想干嘛及大致好坏", "reasoning": "结合盘面区域与周边棋子，用人话讲清为什么推荐另一手或实战为何偏缓", "alternative": "给出主要推荐着法及后续 2~4 手定型思路", "teachingPoint": "一句通俗易懂的棋理/实战要点", "scope": "local 或 global", "limitations": ["基于 KataGo 搜索估算，仅供参考，不代表绝对结论。"]}',
  ].join('\n');

  const prompt = [
    `【事实】\n${task.facts.map((x) => `- ${x}`).join('\n')}`,
    `【评估结论】\n${task.inferences.map((x) => `- ${x}`).join('\n') || '- 证据不足，暂不下结论。'}`,
    `【战略对照】\n${task.strategicNotes.map((x) => `- ${x}`).join('\n') || '- 暂无。'}`,
  ].join('\n\n');

  return { system, prompt };
}

/** 无 LLM 时的自然语言兜底文本 */
export function commentaryTaskToText(task: CommentaryTask): string {
  return [
    `【事实】\n${task.facts.map((x) => `- ${x}`).join('\n')}`,
    `【推论】\n${task.inferences.map((x) => `- ${x}`).join('\n') || '- 证据不足，暂不下结论。'}`,
    `【战略对照】\n${task.strategicNotes.map((x) => `- ${x}`).join('\n') || '- 无。'}`,
    `【局限】\n${task.limitations.map((x) => `- ${x}`).join('\n')}`,
  ].join('\n\n');
}
