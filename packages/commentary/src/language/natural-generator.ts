import type { CommentaryTask } from '../types';
import { getDepthProfile, type CommentaryDepth } from './depth';
import { detectCommentaryIntent, intentLabel, type CommentaryIntent } from './intent';
import { buildSemanticBrief } from './semantics';

export interface NaturalPromptOptions {
  task: CommentaryTask;
  depth?: CommentaryDepth;
  intent?: CommentaryIntent;
  question?: string;
}

/**
 * 3.3 自然语言生成（LLM 提示词构造）：
 * 严格区分「客观事实 / 棋理解释 / 教学建议」，让 LLM 像懂棋的棋手一样自然讲棋，
 * 禁止胜率播报器式堆砌与工程调试术语。
 */
export function buildNaturalCommentaryPrompt(options: NaturalPromptOptions): {
  system: string;
  prompt: string;
  intent: CommentaryIntent;
  depth: CommentaryDepth;
  metricsFooter: string;
} {
  const depth = options.depth ?? 'amateur_dan';
  const depthProfile = getDepthProfile(depth);
  const intent = detectCommentaryIntent({
    task: options.task,
    question: options.question,
    explicitIntent: options.intent,
  });
  const brief = buildSemanticBrief(options.task, intent);

  const system = [
    '你是一位具有深厚围棋实战与教学经验的讲解者，正在和棋友自然交流复盘。',
    '你的任务不是播报 AI 数据，而是帮助棋手真正看懂棋局。',
    '',
    '【讲解深度要求】',
    `当前讲解深度：${depthProfile.label}`,
    depthProfile.styleGuide,
    '',
    '【表达原则】',
    '1. 先讲棋、再带出必要数据；先解释盘面发生了什么，再点明代价或收益。',
    '2. 全程以当前行棋方视角交流，不用让读者自己用 100% 去减黑胜率。',
    '3. 用具体棋盘位置关系（如大场、拆边、接触战、厚薄、先手）说话，不要空洞评价。',
    '4. 明确禁止机械模板句式：「从数据可以看出」「该着的价值在于」「此手导致胜率下降」「综合来看，该着并非最优选择」「AI 推荐此着的原因是」。',
    '5. 严禁在讲解正文出现 visits、ownership、同根局面、local 归属变化等工程调试词。',
    '6. 严禁编造证据中不存在的坐标、变化图或胜率；证据不足时直接诚实说明无法确认。',
    '',
    '【输出 JSON 格式】',
    '{"observation":"这手棋下在哪、想解决什么问题以及大致评价","reasoning":"结合盘面与局部关系解释为什么这样走或为何有更好的选择","alternative":"主要推荐着法及后续 2~4 手定型意图（若无可省略）","teachingPoint":"一句可迁移到实战的思考要点","scope":"local 或 global","limitations":["基于 KataGo 搜索估算，仅供参考，不代表绝对结论。"]}',
  ].join('\n');

  const promptParts = [
    `【本次讲解重点】${intentLabel(intent)}`,
    options.question ? `【棋友追问】${options.question}` : '',
    `【棋局语境】\n- ${brief.boardFocus}\n- ${brief.situationTone}`,
    `【客观事实】\n${options.task.facts.map((x) => `- ${x}`).join('\n')}`,
    options.task.strategicNotes.length > 0
      ? `【战略参考】\n${options.task.strategicNotes.map((x) => `- ${x}`).join('\n')}`
      : '',
    `【后续与备选】\n- ${brief.followUpFocus}${brief.alternativesFocus ? `\n- ${brief.alternativesFocus}` : ''}`,
    options.task.limitations.length > 0
      ? `【证据边界】\n${options.task.limitations.map((x) => `- ${x}`).join('\n')}`
      : '',
  ].filter(Boolean);

  return {
    system,
    prompt: promptParts.join('\n\n'),
    intent,
    depth,
    metricsFooter: brief.metricsFooter,
  };
}

/**
 * 无 LLM 时的自然语言兜底讲解：直接输出人类棋手可读的简洁复盘，不吐原始工程字段。
 */
export function renderNaturalFallback(
  task: CommentaryTask,
  depth: CommentaryDepth = 'amateur_dan',
  explicitIntent?: CommentaryIntent,
): {
  observation: string;
  reasoning: string;
  alternative: string;
  teachingPoint: string;
  metricsFooter: string;
} {
  const intent = detectCommentaryIntent({ task, explicitIntent });
  const brief = buildSemanticBrief(task, intent);

  const observation = `${brief.boardFocus} ${brief.situationTone}`.trim();

  let reasoning = '';
  if (!brief.hasSufficientEvidence) {
    reasoning = '当前这一手还缺少足够的引擎评估或前后对比数据，暂时不能可靠判断棋理得失；建议先做一次单点深入分析后再看。';
  } else if (task.strategicNotes.length > 0) {
    reasoning = task.strategicNotes.join(' ');
  } else {
    reasoning = '这手棋主要涉及当前局部与全局大场之间的轻重取舍，可结合推荐变化对照双方的步调差异。';
  }

  const alternative = [brief.followUpFocus, brief.alternativesFocus].filter(Boolean).join(' ');

  let teachingPoint = '下棋时优先比较“哪里更急、哪里空间更大”，往往比死抠一两目的局部得失更重要。';
  if (depth === 'beginner') {
    teachingPoint = '先看看棋盘上哪里最空、或者哪块棋最危险，把大棋和要紧的棋先走上。';
  } else if (depth === 'advanced') {
    teachingPoint = '大场与急所的取舍取决于前后手的延续价值，落子前先看清对手脱先后最严厉的反抢位置。';
  }

  return {
    observation,
    reasoning,
    alternative,
    teachingPoint,
    metricsFooter: brief.metricsFooter,
  };
}
