import { pointToGtp } from '@gosoul/core';
import type { EvaluationReport, MoveQualityTier, MoveTimelinePoint } from '@gosoul/evaluator';

export interface CoachEvidenceItem {
  source: 'timeline' | 'byPhase' | 'strength' | 'provenance';
  /** 指向 EvaluationReport 的真实字段路径，如 "timeline[42].scoreLoss" */
  field: string;
  value: number | string | null;
  text: string;
}

export interface CoachKeyMove {
  moveNumber: number;
  color: 'B' | 'W';
  /** GTP 坐标，如 "Q16" 或 "pass" */
  move: string;
  phase: 'opening' | 'middlegame' | 'endgame' | 'custom';
  severity: 'inaccuracy' | 'mistake' | 'blunder' | 'ok' | string;
  scoreLoss: number;
  winrateLoss: number;
  importance: 'low' | 'medium' | 'high' | 'unknown';
  evidence: CoachEvidenceItem[];
  uncertain: boolean;
}

export interface CoachReviewView {
  gameId: string;
  rules: string;
  komi: number;
  totalMoves: number;
  phases: Array<{ phase: string; black: unknown; white: unknown }>;
  keyMoves: CoachKeyMove[];
  strength: {
    black: { rankRange: string; badge: '实验/未校准' | '已校准'; basisNote: string };
    white: { rankRange: string; badge: '实验/未校准' | '已校准'; basisNote: string };
  };
  limitations: string[];
}

export interface CoachUiPayload {
  title: string;
  paragraphs: string[];
  keyMoveCards: Array<{
    moveNumber: number;
    move: string;
    label: string;
    detail: string;
    uncertainty?: string;
  }>;
  caveats: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function isValidEvaluationReport(raw: unknown): raw is EvaluationReport {
  if (!isObj(raw)) return false;
  if (typeof raw.gameId !== 'string' || !raw.gameId) return false;
  if (typeof raw.rules !== 'string' || typeof raw.komi !== 'number') return false;
  if (!isObj(raw.boardSize) || typeof raw.boardSize.w !== 'number' || typeof raw.boardSize.h !== 'number') return false;
  if (!Array.isArray(raw.timeline)) return false;
  if (!raw.timeline.every((pt) => isObj(pt) && typeof pt.turn === 'number' && (pt.color === 'B' || pt.color === 'W' || pt.color === null) && typeof pt.scoreLoss === 'number' && typeof pt.winrateLoss === 'number' && typeof pt.tier === 'string')) return false;
  if (!isObj(raw.phases) || typeof raw.phases.openingEnd !== 'number' || typeof raw.phases.endgameStart !== 'number') return false;
  if (!isObj(raw.byPhase) || !isObj(raw.byPhase.all)) return false;
  if (!isObj(raw.strength) || !isObj(raw.strength.black) || !isObj(raw.strength.white)) return false;
  for (const side of [raw.strength.black, raw.strength.white]) {
    if (typeof side.rankRange !== 'string' || typeof side.experimentalLabel !== 'string' || typeof side.basisNote !== 'string') return false;
  }
  if (!isObj(raw.provenance) || !Array.isArray(raw.provenance.movesNeedingAllowMoves) || typeof raw.provenance.totalMoves !== 'number' || typeof raw.provenance.sameRootEnforced !== 'boolean') return false;
  return true;
}

function resolvePhase(turn: number, phases: EvaluationReport['phases']): 'opening' | 'middlegame' | 'endgame' {
  if (turn <= phases.openingEnd) return 'opening';
  if (turn >= phases.endgameStart) return 'endgame';
  return 'middlegame';
}

function mapSeverity(tier: MoveQualityTier): CoachKeyMove['severity'] {
  if (tier === 'inaccuracy' || tier === 'mistake' || tier === 'blunder') return tier;
  if (tier === 'uncertain') return 'uncertain';
  return 'ok';
}

function mapImportance(pt: MoveTimelinePoint): CoachKeyMove['importance'] {
  if (pt.tier === 'uncertain' || pt.needsAllowMoves) return 'unknown';
  if (pt.tier === 'blunder' || pt.winrateLoss >= 0.15 || pt.scoreLoss >= 6) return 'high';
  if (pt.tier === 'mistake' || pt.winrateLoss >= 0.05 || pt.scoreLoss >= 2.5) return 'medium';
  return 'low';
}

const TIER_ZH: Record<string, string> = {
  blunder: '恶手',
  mistake: '失误',
  inaccuracy: '欠佳',
  uncertain: '不确定',
  ok: '正常',
};

const PHASE_ZH: Record<string, string> = {
  opening: '布局',
  middlegame: '中盘',
  endgame: '官子',
  custom: '自选',
};

function priorityScore(pt: MoveTimelinePoint): number {
  const tierWeight =
    pt.tier === 'blunder' ? 1000 :
    pt.tier === 'mistake' ? 500 :
    pt.tier === 'inaccuracy' ? 200 :
    pt.tier === 'uncertain' ? 50 : 0;
  return tierWeight + pt.scoreLoss * 10 + pt.winrateLoss * 100;
}

/**
 * 纯函数：只从 EvaluationReport 已有字段构造 CoachReviewView，
 * 绝不重算损目、六档、吻合度或棋力。
 */
export function buildCoachReviewView(
  report: EvaluationReport,
  opts: { maxKeyMoves?: number; includePhases?: boolean } = {},
): CoachReviewView {
  const maxKeyMoves = opts.maxKeyMoves ?? 5;
  const includePhases = opts.includePhases ?? true;

  const phases: CoachReviewView['phases'] = includePhases
    ? (['all', 'opening', 'middlegame', 'endgame'] as const)
        .filter((k) => Boolean(report.byPhase[k]))
        .map((k) => ({
          phase: k,
          black: report.byPhase[k].black,
          white: report.byPhase[k].white,
        }))
    : [];

  // 从 report.timeline 中筛选关键手（优先失误/恶手；空 timeline 返回空）
  const indexed = report.timeline
    .map((pt, idx) => ({ pt, idx }))
    .filter(({ pt }) => pt.color === 'B' || pt.color === 'W')
    .filter(({ pt }) =>
      pt.tier === 'blunder' ||
      pt.tier === 'mistake' ||
      pt.tier === 'inaccuracy' ||
      pt.needsAllowMoves ||
      pt.tier === 'uncertain',
    );

  indexed.sort((a, b) => priorityScore(b.pt) - priorityScore(a.pt) || a.pt.turn - b.pt.turn);
  const picked = indexed.slice(0, Math.max(0, maxKeyMoves));
  picked.sort((a, b) => a.pt.turn - b.pt.turn);

  const keyMoves: CoachKeyMove[] = picked.map(({ pt, idx }) => {
    const color = pt.color as 'B' | 'W';
    const move = pointToGtp(pt.movePoint, report.boardSize);
    const phase = resolvePhase(pt.turn, report.phases);
    const uncertain = pt.tier === 'uncertain' || pt.needsAllowMoves;

    const evidence: CoachEvidenceItem[] = [
      {
        source: 'timeline',
        field: `timeline[${idx}].tier`,
        value: pt.tier,
        text: `第${pt.turn}手（${color === 'B' ? '黑' : '白'} ${move}）在评估报告中判定为 ${pt.tier}`,
      },
      {
        source: 'timeline',
        field: `timeline[${idx}].scoreLoss`,
        value: Number(pt.scoreLoss.toFixed(2)),
        text: `目差损失为 ${pt.scoreLoss.toFixed(2)} 目`,
      },
      {
        source: 'timeline',
        field: `timeline[${idx}].winrateLoss`,
        value: Number(pt.winrateLoss.toFixed(4)),
        text: `胜率损失为 ${(pt.winrateLoss * 100).toFixed(1)}%`,
      },
    ];

    if (pt.needsAllowMoves) {
      evidence.push({
        source: 'provenance',
        field: 'provenance.movesNeedingAllowMoves',
        value: pt.turn,
        text: `第${pt.turn}手未进入根局面候选，缺少 allowMoves 定向补算，结论需要进一步验证`,
      });
    }

    return {
      moveNumber: pt.turn,
      color,
      move,
      phase,
      severity: mapSeverity(pt.tier),
      scoreLoss: pt.scoreLoss,
      winrateLoss: pt.winrateLoss,
      importance: mapImportance(pt),
      evidence,
      uncertain,
    };
  });

  const limitations: string[] = [];
  if (report.timeline.length === 0 || report.provenance.totalMoves === 0) {
    limitations.push('当前评估报告未包含着法时间线数据，无法提取关键手，需要进一步验证。');
  }
  if (report.provenance.movesNeedingAllowMoves.length > 0) {
    limitations.push(
      `部分关键手缺少定向分析（第 ${report.provenance.movesNeedingAllowMoves.join('、')} 手未进根局面候选），相关损目与定级需要进一步验证。`,
    );
  }
  if (!report.provenance.sameRootEnforced) {
    limitations.push('部分手数未通过同根局面校验，损失指标可信度受限。');
  }
  if (
    report.strength.black.experimentalLabel === '实验/未校准' ||
    report.strength.white.experimentalLabel === '实验/未校准'
  ) {
    limitations.push('棋力估计当前标记为「实验/未校准」，仅供参考，不作为权威段位依据。');
  }
  if (report.timeline.some((t) => t.tier === 'uncertain')) {
    limitations.push('存在访问数不足或未收敛的局面，已标记为不确定，需要进一步验证。');
  }

  return {
    gameId: report.gameId,
    rules: report.rules,
    komi: report.komi,
    totalMoves: report.provenance.totalMoves,
    phases,
    keyMoves,
    strength: {
      black: {
        rankRange: report.strength.black.rankRange,
        badge: report.strength.black.experimentalLabel,
        basisNote: report.strength.black.basisNote,
      },
      white: {
        rankRange: report.strength.white.rankRange,
        badge: report.strength.white.experimentalLabel,
        basisNote: report.strength.white.basisNote,
      },
    },
    limitations,
  };
}

/**
 * 生成给 Claude 复盘 UI 与教练工具直接消费的只读摘要（所有数字均追溯至 CoachReviewView）。
 */
export function buildCoachUiPayload(view: CoachReviewView): CoachUiPayload {
  const allPhase = view.phases.find((p) => p.phase === 'all') as
    | { phase: string; black?: { avgScoreLoss?: number; agreement?: { top1Rate?: number; goodRate?: number } }; white?: { avgScoreLoss?: number; agreement?: { top1Rate?: number; goodRate?: number } } }
    | undefined;

  const paragraphs: string[] = [];
  paragraphs.push(
    `本局（${view.gameId}）采用 ${view.rules} 规则、贴目 ${view.komi}，报告共覆盖 ${view.totalMoves} 手。`,
  );

  if (allPhase?.black && allPhase?.white && view.totalMoves > 0) {
    const bLoss = (allPhase.black.avgScoreLoss ?? 0).toFixed(2);
    const wLoss = (allPhase.white.avgScoreLoss ?? 0).toFixed(2);
    const bTop1 = ((allPhase.black.agreement?.top1Rate ?? 0) * 100).toFixed(1);
    const wTop1 = ((allPhase.white.agreement?.top1Rate ?? 0) * 100).toFixed(1);
    paragraphs.push(
      `全盘统计显示：黑方平均目差损失 ${bLoss} 目、一选吻合率 ${bTop1}%；白方平均目差损失 ${wLoss} 目、一选吻合率 ${wTop1}%。`,
    );
  }

  if (view.keyMoves.length > 0) {
    const summaryMoves = view.keyMoves
      .map((km) => {
        const side = km.color === 'B' ? '黑' : '白';
        const sev = TIER_ZH[km.severity] ?? km.severity;
        return `第${km.moveNumber}手(${side}${km.move}·${sev}·损${km.scoreLoss.toFixed(1)}目)`;
      })
      .join('、');
    paragraphs.push(
      `本次提取 ${view.keyMoves.length} 处关键手：${summaryMoves}。由于报告仅含全局评估与损目统计，具体局部攻防变化需要进一步验证。`,
    );
  } else {
    paragraphs.push('当前报告中未筛选出可追溯的关键失误或恶手，局部细节需要进一步验证。');
  }

  paragraphs.push(
    `棋力参考：黑方「${view.strength.black.rankRange}」（${view.strength.black.badge}），白方「${view.strength.white.rankRange}」（${view.strength.white.badge}）。`,
  );

  const keyMoveCards = view.keyMoves.map((km) => {
    const sev = TIER_ZH[km.severity] ?? km.severity;
    const phaseLabel = PHASE_ZH[km.phase] ?? km.phase;
    return {
      moveNumber: km.moveNumber,
      move: km.move,
      label: `${phaseLabel} · ${sev}`,
      detail: `${km.color === 'B' ? '黑' : '白'} ${km.move}：目差损失 ${km.scoreLoss.toFixed(2)} 目，胜率损失 ${(km.winrateLoss * 100).toFixed(1)}%（依据：${km.evidence.map((e) => e.field).join(', ')}）`,
      ...(km.uncertain ? { uncertainty: '缺少定向补算或访问数不足，需要进一步验证' } : {}),
    };
  });

  return {
    title: `AI 教练复盘摘要（${view.gameId}）`,
    paragraphs,
    keyMoveCards,
    caveats: view.limitations,
  };
}
