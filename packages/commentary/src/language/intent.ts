import type { CommentaryTask } from '../types';

export type CommentaryIntent =
  | 'move_quality'
  | 'why_recommended'
  | 'direction_shape'
  | 'attack_defense'
  | 'thickness_sacrifice'
  | 'compare_candidates'
  | 'follow_up_pv'
  | 'variation_check';

export interface DetectIntentInput {
  task: CommentaryTask;
  question?: string;
  explicitIntent?: CommentaryIntent;
}

/**
 * 3.1 讲解意图识别：根据用户追问、盘面语境与候选差异识别真正需要讲解的切入点，
 * 避免所有局面都套用同一套固定四段式模板。
 */
export function detectCommentaryIntent(input: DetectIntentInput): CommentaryIntent {
  if (input.explicitIntent) return input.explicitIntent;
  const q = (input.question ?? '').trim();

  if (q) {
    if (/如果|要是|假如|反击|成立|不行/.test(q)) return 'variation_check';
    if (/后续|接下来|怎么接|怎么走|变化/.test(q)) return 'follow_up_pv';
    if (/为什么推荐|推荐.*为什么|一选|改下/.test(q)) return 'why_recommended';
    if (/厚势|弃子|转换|取舍|外势|实地/.test(q)) return 'thickness_sacrifice';
    if (/攻|守|杀|做活|治孤|打入|侵消/.test(q)) return 'attack_defense';
    if (/棋形|效率|方向|大场|急所|拆|挂/.test(q)) return 'direction_shape';
    if (/对比|区别|二选|备选|哪个好/.test(q)) return 'compare_candidates';
    return 'move_quality';
  }

  const { evidence, topic, severity } = input.task;
  const ctx = evidence.boardContext;
  if (ctx?.actualContext.includes('接触战') || topic === 'TACTICS') {
    return 'attack_defense';
  }
  if (topic === 'OPENING' || topic === 'SHAPE') {
    return 'direction_shape';
  }
  if (severity === 'BEST' && evidence.candidates.length >= 2) {
    return 'compare_candidates';
  }
  if (evidence.actualMoveGtp !== evidence.recommendedMoveGtp && (severity === 'MISTAKE' || severity === 'BLUNDER')) {
    return 'why_recommended';
  }
  return 'move_quality';
}

export function intentLabel(intent: CommentaryIntent): string {
  switch (intent) {
    case 'move_quality': return '评价实战得失';
    case 'why_recommended': return '解释推荐着法棋理';
    case 'direction_shape': return '分析棋形与全局方向';
    case 'attack_defense': return '分析局部攻防与接触战';
    case 'thickness_sacrifice': return '分析厚薄、实地与弃子取舍';
    case 'compare_candidates': return '对比多选点战略差异';
    case 'follow_up_pv': return '推演后续应对与定型';
    case 'variation_check': return '验证特定变化是否成立';
  }
}
