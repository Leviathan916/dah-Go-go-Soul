/** 着法质量分类：俗手 / 疑问手 / 恶手，用于棋盘标记与复盘标签。 */
import type { Evaluation } from '@gosoul/core';

export type MoveQualityKind = 'best' | 'good' | 'vulgar' | 'doubtful' | 'blunder';

export interface MoveQuality {
  kind: MoveQualityKind;
  label: string;
  color: string;
  /** 行棋方视角的目差损失（目） */
  loss: number;
}

/** 阈值：<0.5 好手；0.5–1.5 俗手；1.5–3 疑问手；>3 恶手。 */
export function classifyMoveLoss(loss: number): MoveQuality {
  const l = Math.max(0, loss);
  if (l < 0.5) return { kind: 'best', label: '好手', color: '#2fa36b', loss: l };
  if (l < 1.5) return { kind: 'vulgar', label: '俗手', color: '#d4a017', loss: l };
  if (l < 3) return { kind: 'doubtful', label: '疑问手', color: '#a9662a', loss: l };
  return { kind: 'blunder', label: '恶手', color: '#d23b2f', loss: l };
}

function moverLead(evaluation: Evaluation, color: 'B' | 'W'): number {
  return color === 'B' ? evaluation.scoreLead : -evaluation.scoreLead;
}

/** 用“落子前的最佳评估”和“落子后的评估”算这一步损失。缺数据返回 undefined。 */
export function classifyPlayedMove(parent: Evaluation | undefined, child: Evaluation | undefined, mover: 'B' | 'W'): MoveQuality | undefined {
  if (!parent || !child) return undefined;
  const bestBlack = parent.candidates[0]?.scoreLead ?? parent.scoreLead;
  const best = mover === 'B' ? bestBlack : -bestBlack;
  const played = moverLead(child, mover);
  return classifyMoveLoss(best - played);
}
