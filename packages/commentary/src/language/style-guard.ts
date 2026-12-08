export interface StyleValidationResult {
  ok: boolean;
  issues: string[];
  shouldRetry: boolean;
}

const ROBOTIC_PHRASES: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /从数据可以看出/, reason: '包含机械开头「从数据可以看出」' },
  { pattern: /该着的价值在于/, reason: '包含机械句式「该着的价值在于」' },
  { pattern: /此手导致胜率下降/, reason: '包含胜率播报式句式「此手导致胜率下降」' },
  { pattern: /综合来看[，,]?该着并非最优/, reason: '包含套话「综合来看，该着并非最优」' },
  { pattern: /AI\s*推荐此着的原因是/, reason: '包含机械句式「AI推荐此着的原因是」' },
  { pattern: /同一落子前根局面/, reason: '泄露内部工程术语「同一落子前根局面」' },
  { pattern: /\blocal\s*归属变化|\bownership\b/i, reason: '正文中出现原始引擎字段 ownership/local 归属' },
  { pattern: /\b\d+\s*visits\b/i, reason: '正文中直接堆砌 visits 计数' },
];

/**
 * 3.5 表达质量校验：检测机械翻译腔、引擎日志复述与空洞的纯数据拼接。
 * 最多触发 1 次有限重试，不阻塞 KataGo 正常分析。
 */
export function validateNaturalStyle(text: string): StyleValidationResult {
  const clean = text.trim();
  const issues: string[] = [];

  if (clean.length < 18) {
    issues.push('讲解过短，未说清棋局逻辑');
  }

  for (const rule of ROBOTIC_PHRASES) {
    if (rule.pattern.test(clean)) {
      issues.push(rule.reason);
    }
  }

  // 检测是否只是在复读百分比/目数而几乎没有围棋语义词
  const pctCount = (clean.match(/\d+(?:\.\d+)?%/g) ?? []).length;
  const goWords = (clean.match(/大场|角|边|中腹|棋形|效率|厚|薄|实地|外势|先手|后手|攻|守|连接|断|眼|劫|定型|方向|急所|弃子/g) ?? []).length;
  if (pctCount >= 3 && goWords <= 1) {
    issues.push('过度堆砌胜率数字而缺乏围棋棋理说明');
  }

  return {
    ok: issues.length === 0,
    issues,
    shouldRetry: issues.length > 0,
  };
}
