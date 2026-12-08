import type { CommentaryTask } from '../types';
import type { CommentaryIntent } from './intent';

export interface SemanticBrief {
  intent: CommentaryIntent;
  playerSide: '黑方' | '白方';
  opponentSide: '黑方' | '白方';
  /** 局势主动权与损失定性（不含原始 visits 等调试词） */
  situationTone: string;
  /** 局部棋盘关系与方向对比 */
  boardFocus: string;
  /** 后续应对与参考变化 */
  followUpFocus: string;
  /** 候选选择对比 */
  alternativesFocus: string;
  /** 客观数据角标（仅供折叠/底部参考，不塞入正文） */
  metricsFooter: string;
  hasSufficientEvidence: boolean;
}

/**
 * 3.2 棋理语义组织：将 KataGo 引擎指标转化为围棋语境下的客观语义，
 * 证据不足时诚实保留缺口，绝不凭胜率下跌强行编造棋形/死活结论。
 */
export function buildSemanticBrief(task: CommentaryTask, intent: CommentaryIntent): SemanticBrief {
  const { evidence, confidence } = task;
  const isBlack = evidence.player === 'B';
  const playerSide = isBlack ? '黑方' : '白方';
  const opponentSide = isBlack ? '白方' : '黑方';
  const hasSufficientEvidence = confidence !== 'INSUFFICIENT_EVIDENCE' && !!evidence.before;

  const wr = (wBlack: number) => ((isBlack ? wBlack : 1 - wBlack) * 100).toFixed(1);
  const actualWr = evidence.after ? `${wr(evidence.after.winrateBlack)}%` : '未知';
  const beforeWr = evidence.before ? `${wr(evidence.before.winrateBlack)}%` : '未知';

  let situationTone = '当前局面缺少完整评估，暂无法可靠判断得失。';
  if (hasSufficientEvidence && evidence.before) {
    const best = evidence.before.candidates[0];
    const actualCand = evidence.before.candidates.find((c) => c.gtp === evidence.actualMoveGtp);
    const loss = best && actualCand
      ? Math.max(0, (isBlack ? 1 : -1) * (best.scoreLeadBlack - actualCand.scoreLeadBlack))
      : null;

    if (evidence.actualMoveGtp === evidence.recommendedMoveGtp || (loss !== null && loss < 0.4)) {
      situationTone = `${playerSide}这手棋步调合理，与 AI 首选方向基本一致，稳住了当前主动权。`;
    } else if (loss !== null && loss < 2.0) {
      situationTone = `${playerSide}实战略微偏缓，局部或方向上大致亏了约 ${loss.toFixed(1)} 目，整体仍属细小差距。`;
    } else if (loss !== null && loss < 5.0) {
      situationTone = `${playerSide}这一手有明显商榷余地，大致损失约 ${loss.toFixed(1)} 目，让${opponentSide}获得更舒服的腾挪或反抢大场机会。`;
    } else if (loss !== null) {
      situationTone = `${playerSide}这一手失分较大（约 ${loss.toFixed(1)} 目），局势主动权明显向${opponentSide}倾斜。`;
    } else {
      situationTone = `${playerSide}实战选点未进入落子前主流候选，需要留意局部与全局的平衡。`;
    }
  }

  const ctx = evidence.boardContext;
  const actualWhere = ctx ? `${ctx.actualRegion} ${evidence.actualMoveGtp}（${ctx.actualContext}）` : evidence.actualMoveGtp;
  const recWhere = evidence.recommendedMoveGtp
    ? (ctx?.recommendedRegion ? `${ctx.recommendedRegion} ${evidence.recommendedMoveGtp}（${ctx.recommendedContext ?? '候选推荐'}）` : evidence.recommendedMoveGtp)
    : '';

  const boardFocus = recWhere && evidence.recommendedMoveGtp !== evidence.actualMoveGtp
    ? `${playerSide}实战下在${actualWhere}；而更值得优先考虑的是${recWhere}。`
    : `${playerSide}落在${actualWhere}。`;

  const bestCand = evidence.candidates[0];
  const followUpFocus = bestCand && bestCand.pv.length > 1
    ? `若按推荐下法展开，常见参考进程为 ${bestCand.pv.slice(0, 4).join(' → ')}。`
    : '当前缺少足够深的后续变化图，具体应对需结合局部再看。';

  const alt = evidence.candidates[1];
  const alternativesFocus = alt
    ? `除一选外，${alt.gtp} 也是可行选择（${playerSide}胜率约 ${wr(alt.winrateBlack)}%）。`
    : '';

  const visits = evidence.before?.visits ?? evidence.after?.visits ?? 0;
  const metricsFooter = `第 ${evidence.moveNumber} 手 · ${playerSide}胜率 ${beforeWr} → ${actualWr} · ${visits} visits · 置信度 ${confidence}`;

  return {
    intent,
    playerSide,
    opponentSide,
    situationTone,
    boardFocus,
    followUpFocus,
    alternativesFocus,
    metricsFooter,
    hasSufficientEvidence,
  };
}
