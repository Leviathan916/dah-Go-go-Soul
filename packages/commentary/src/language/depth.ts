export type CommentaryDepth = 'beginner' | 'amateur_dan' | 'advanced';

export interface DepthProfile {
  depth: CommentaryDepth;
  label: string;
  styleGuide: string;
}

const DEPTH_PROFILES: Record<CommentaryDepth, DepthProfile> = {
  beginner: {
    depth: 'beginner',
    label: '入门讲解',
    styleGuide: [
      '面向围棋初学者：用通俗直白的大白话讲清楚“这手棋想干嘛、哪里有断点或危险、更好的位置好在哪里”。',
      '尽量少用未经解释的生僻术语；若提到“气、断点、大场、先手”，顺带用半句话点明意思。',
      '控制篇幅精炼，不展开过深的变化分支。',
    ].join('\n'),
  },
  amateur_dan: {
    depth: 'amateur_dan',
    label: '业余段位',
    styleGuide: [
      '面向有实战经验的业余段位棋手：重点讲清棋形效率、全局方向、攻守转换、厚势利用与局部/全局取舍。',
      '自然使用围棋常见术语（如大场、急所、厚薄、先手、弃子、侵消），不堆砌、不生硬。',
      '结合推荐变化的前 2~4 手说明后续意图的衔接。',
    ].join('\n'),
  },
  advanced: {
    depth: 'advanced',
    label: '高水平棋理',
    styleGuide: [
      '面向高段与深入研究场景：重点剖析候选着法之间的战略权衡、先后手价值、潜在味道与厚薄效率对比。',
      '可讨论多选点各自的代价与适用前提，指出后续变化成立或不成立的关键节点。',
      '保持客观克制，对搜索深度有限处明确边界，不把估算绝对化。',
    ].join('\n'),
  },
};

/**
 * 3.4 讲解深度适配：由用户主动选择深度（绝不擅自猜测用户段位），
 * 三个层级共享同一套分析事实，只调整表达深度与术语密度。
 */
export function getDepthProfile(depth: CommentaryDepth = 'amateur_dan'): DepthProfile {
  return DEPTH_PROFILES[depth] ?? DEPTH_PROFILES.amateur_dan;
}
