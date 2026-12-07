/**
 * 教练证据（整改手册任务 7.1）。
 *
 * 每一条讲解用的判断都应该能追溯到某一次真实分析结果。工具返回
 * `CoachingEvidence[]`，SKILL.md 要求讲解时引用对应条目；没有证据的判断
 * 必须明确标注为不确定/个人判断。
 *
 * 注意：`life-and-death` 类型只能由**可验证的变化图或棋盘状态**产生。
 * 不允许因为 ownership 翻转或目差变化就自动声称“这里死了/活了”。
 */

export type EvidenceType =
  | 'board' | 'candidate' | 'pv' | 'ownership' | 'score' | 'winrate' | 'life-and-death';

export interface CoachingEvidence {
  type: EvidenceType;
  /** 证据对应的手数（0 = 起始局面） */
  sourceTurn: number;
  description: string;
}

export class EvidenceCollector {
  private readonly items: CoachingEvidence[] = [];

  constructor(private readonly sourceTurn: number) {}

  add(type: EvidenceType, description: string, sourceTurn: number = this.sourceTurn): this {
    this.items.push({ type, sourceTurn, description });
    return this;
  }

  board(description: string, sourceTurn?: number): this { return this.add('board', description, sourceTurn); }
  score(description: string, sourceTurn?: number): this { return this.add('score', description, sourceTurn); }
  winrate(description: string, sourceTurn?: number): this { return this.add('winrate', description, sourceTurn); }
  candidate(description: string, sourceTurn?: number): this { return this.add('candidate', description, sourceTurn); }
  pv(description: string, sourceTurn?: number): this { return this.add('pv', description, sourceTurn); }
  ownership(description: string, sourceTurn?: number): this { return this.add('ownership', description, sourceTurn); }

  /**
   * 死活结论不是“算出来的数字”，必须来自可验证的变化图或棋盘事实。
   * 没有验证依据时不要调用；用 ownership 证据 + 不确定措辞代替。
   */
  lifeDeath(description: string, sourceTurn?: number): this { return this.add('life-and-death', description, sourceTurn); }

  list(): CoachingEvidence[] { return [...this.items]; }
  get size(): number { return this.items.length; }
}

export const EVIDENCE_TYPES: readonly EvidenceType[] = [
  'board', 'candidate', 'pv', 'ownership', 'score', 'winrate', 'life-and-death',
];
