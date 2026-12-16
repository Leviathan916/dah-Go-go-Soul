import { gtpToPoint, type BoardSize, type Color, type Evaluation } from '@gosoul/core';
import {
  STANDARD_DISCLAIMER,
  type AnalysisEvidence,
  type CommentaryResult,
  type CommentaryTask,
  type EvidenceValidationResult,
  type EvidenceViolation,
} from './types';

export interface EvidenceExpectation {
  gameId?: string;
  nodeId: string;
  moveNumber: number;
  player: Color;
  boardSize: BoardSize;
  analysisRevision: number;
  docEpoch?: number;
  /** 低于此访问数不阻断，但会标记 LOW_VISITS */
  minVisits?: number;
  /** 宿主可直接传 Game.evalCache，独立验证目标节点确有有效评估 */
  evalCache?: { get(nodeId: string): Evaluation | undefined };
}

const ok = (violations: EvidenceViolation[]): EvidenceValidationResult => ({
  valid: violations.every((v) => !v.fatal),
  violations,
});

const v = (code: string, message: string, fatal = true): EvidenceViolation => ({ code, message, fatal });

/** 同一手证据的 7 项硬校验 + 访问数降级标记。 */
export function validateEvidence(evidence: AnalysisEvidence, expected: EvidenceExpectation): EvidenceValidationResult {
  const violations: EvidenceViolation[] = [];

  if (expected.gameId !== undefined && evidence.gameId !== expected.gameId) {
    violations.push(v('GAME_MISMATCH', `gameId ${evidence.gameId} 与期望 ${expected.gameId} 不一致`));
  }
  if (evidence.nodeId !== expected.nodeId) {
    violations.push(v('NODE_MISMATCH', `nodeId ${evidence.nodeId} 与目标 ${expected.nodeId} 不一致`));
  }
  if (evidence.moveNumber !== expected.moveNumber) {
    violations.push(v('MOVE_NUMBER_MISMATCH', `moveNumber ${evidence.moveNumber} 与目标 ${expected.moveNumber} 不一致`));
  }
  if (evidence.player !== expected.player) {
    violations.push(v('PLAYER_MISMATCH', `player ${evidence.player} 与实际行棋方 ${expected.player} 不一致`));
  }
  if (evidence.boardSize.w !== expected.boardSize.w || evidence.boardSize.h !== expected.boardSize.h) {
    violations.push(v('BOARD_SIZE_MISMATCH', `boardSize ${evidence.boardSize.w}x${evidence.boardSize.h} 与目标 ${expected.boardSize.w}x${expected.boardSize.h} 不一致`));
  }

  const actual = gtpToPoint(evidence.actualMoveGtp, expected.boardSize);
  if (actual === undefined) {
    violations.push(v('ILLEGAL_ACTUAL_MOVE', `actualMoveGtp "${evidence.actualMoveGtp}" 不是合法 GTP 坐标`));
  }

  if (evidence.recommendedMoveGtp !== null) {
    const recommended = gtpToPoint(evidence.recommendedMoveGtp, expected.boardSize);
    if (recommended === undefined) {
      violations.push(v('ILLEGAL_RECOMMENDED_MOVE', `recommendedMoveGtp "${evidence.recommendedMoveGtp}" 不是合法 GTP 坐标`));
    }
    if (!evidence.candidates.some((c) => c.gtp === evidence.recommendedMoveGtp)) {
      violations.push(v('RECOMMENDED_NOT_IN_CANDIDATES', `推荐着法 ${evidence.recommendedMoveGtp} 不在候选列表中`));
    }
  } else if (evidence.candidates.length > 0) {
    violations.push(v('MISSING_RECOMMENDED_MOVE', '有候选点但 recommendedMoveGtp 为 null'));
  }

  // PV 必须属于对应候选：首项等于候选 GTP，后续坐标必须合法。
  for (const cand of evidence.candidates) {
    if (cand.pv.length > 0 && cand.pv[0] !== cand.gtp) {
      violations.push(v('PV_NOT_OWNED_BY_CANDIDATE', `候选 ${cand.gtp} 的 PV 首项是 ${cand.pv[0]}，不属于该候选`, true));
    }
    for (const move of cand.pv) {
      if (gtpToPoint(move, expected.boardSize) === undefined) {
        violations.push(v('ILLEGAL_PV_MOVE', `候选 ${cand.gtp} 的 PV 含非法坐标 ${move}`, true));
        break;
      }
    }
  }

  if (expected.evalCache) {
    const cached = expected.evalCache.get(evidence.nodeId);
    if (!cached && evidence.after) {
      violations.push(v('EVAL_CACHE_MISSING', `目标节点 ${evidence.nodeId} 在 EvalCache 中没有有效评估`));
    } else if (cached && evidence.after && (cached.metadata.rules !== evidence.after.rules || cached.metadata.komi !== evidence.after.komi)) {
      violations.push(v('EVAL_CACHE_CONFIG_MISMATCH', 'EvalCache 评估的规则/贴目与证据不一致'));
    }
  }

  if (evidence.analysisRevision !== expected.analysisRevision) {
    violations.push(v('STALE_ANALYSIS_REVISION', `analysisRevision ${evidence.analysisRevision} 已过期（当前 ${expected.analysisRevision}）`));
  }
  if (expected.docEpoch !== undefined && evidence.docEpoch !== undefined && evidence.docEpoch !== expected.docEpoch) {
    violations.push(v('STALE_DOC_EPOCH', `docEpoch ${evidence.docEpoch} 与当前 ${expected.docEpoch} 不一致，可能已换盘/重载`));
  }

  const minVisits = expected.minVisits ?? 10;
  const visits = evidence.before?.visits ?? 0;
  if (visits < minVisits) {
    violations.push(v('LOW_VISITS', `访问数 ${visits} 低于最低要求 ${minVisits}，只能降级为 INSUFFICIENT_EVIDENCE`, false));
  }

  return ok(violations);
}

/** 校验 CommentaryResult 的结构化约束，而不是用脆弱文本正则判断“是否幻觉”。 */
export function validateCommentaryResult(
  result: CommentaryResult,
  evidence: AnalysisEvidence,
  expected: EvidenceExpectation,
): EvidenceValidationResult {
  const base = validateEvidence(evidence, expected);
  const violations = [...base.violations];

  if (result.gameId !== evidence.gameId) violations.push(v('RESULT_GAME_MISMATCH', '结果 gameId 与证据不一致'));
  if (result.nodeId !== evidence.nodeId) violations.push(v('RESULT_NODE_MISMATCH', '结果 nodeId 与证据不一致'));
  if (result.moveNumber !== evidence.moveNumber) violations.push(v('RESULT_MOVE_NUMBER_MISMATCH', '结果 moveNumber 与证据不一致'));
  if (result.scope !== 'local' && result.scope !== 'global') violations.push(v('INVALID_SCOPE', 'scope 必须是 local 或 global'));
  if (!Array.isArray(result.limitations)) violations.push(v('MISSING_LIMITATIONS', 'limitations 必须是数组'));
  if (!result.limitations.some((x) => x.includes('仅供参考'))) {
    violations.push(v('MISSING_DISCLAIMER', `limitations 缺少固定免责提示：${STANDARD_DISCLAIMER}`, false));
  }
  if (result.analysisRevision !== evidence.analysisRevision) {
    violations.push(v('RESULT_STALE_ANALYSIS_REVISION', '结果 analysisRevision 与证据不一致'));
  }
  if (result.docEpoch !== undefined && evidence.docEpoch !== undefined && result.docEpoch !== evidence.docEpoch) {
    violations.push(v('RESULT_STALE_DOC_EPOCH', '结果 docEpoch 与证据不一致'));
  }
  if (!result.evidenceRef || typeof result.evidenceRef !== 'object') {
    violations.push(v('RESULT_EVIDENCE_REF_MISSING', '结果缺少 evidenceRef'));
  } else if (result.evidenceRef.visits !== (evidence.before?.visits ?? 0)) {
    violations.push(v('RESULT_VISITS_MISMATCH', '结果 evidenceRef.visits 与 before 评估不一致'));
  }

  // 自由文本中的数字/坐标白名单：只允许 evidence 中出现过的数值与坐标。
  const allowedNumbers = new Set<number>([0, 100, evidence.moveNumber]);
  const allowedCoords = new Set<string>(['PASS']);
  const addNum = (x: number | undefined) => { if (x !== undefined && Number.isFinite(x)) allowedNumbers.add(Math.round(x * 10) / 10); };
  const addCoord = (x: string | null | undefined) => { if (x) allowedCoords.add(x.toUpperCase()); };
  addCoord(evidence.actualMoveGtp); addCoord(evidence.recommendedMoveGtp);
  for (const snap of [evidence.before, evidence.after]) {
    if (!snap) continue;
    addNum(snap.winrateBlack * 100); addNum(snap.scoreLeadBlack); addNum(snap.visits);
    for (const c of snap.candidates) { addCoord(c.gtp); addNum(c.winrateBlack * 100); addNum(c.scoreLeadBlack); addNum(c.visits); c.pv.forEach(addCoord); }
  }
  for (const c of evidence.candidates) {
    addCoord(c.gtp); addNum(c.winrateBlack * 100); addNum(c.scoreLeadBlack); addNum(c.visits); c.pv.forEach(addCoord);
    if (evidence.before?.candidates[0]) addNum(Math.abs(evidence.before.candidates[0].scoreLeadBlack - c.scoreLeadBlack));
    if (evidence.before?.candidates[0]) addNum(Math.abs(evidence.before.candidates[0].winrateBlack * 100 - c.winrateBlack * 100));
  }
  const text = Object.values(result.explanation).join(' ');
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*%/g)) {
    const n = Number(m[1]);
    if (![...allowedNumbers].some((x) => Math.abs(x - n) <= 0.2)) violations.push(v('FABRICATED_NUMBER', `百分比 ${m[1]}% 不在证据白名单内`));
  }
  for (const m of text.matchAll(/([+-]?\d+(?:\.\d+)?)\s*目/g)) {
    const n = Number(m[1]);
    if (![...allowedNumbers].some((x) => Math.abs(x - n) <= 0.2)) violations.push(v('FABRICATED_NUMBER', `目数 ${m[1]} 不在证据白名单内`));
  }
  for (const m of text.toUpperCase().matchAll(/\b([A-HJ-T](?:1\d|[1-9]))\b/g)) {
    const c = m[1]!;
    if (!allowedCoords.has(c)) violations.push(v('FABRICATED_COORD', `坐标 ${c} 不在实际手/候选/PV 白名单内`));
  }

  if (result.recommendedMove !== evidence.recommendedMoveGtp) {
    violations.push(v('RESULT_RECOMMENDED_MISMATCH', '结果推荐着法与证据不一致'));
  }
  if (result.actualMove !== evidence.actualMoveGtp) {
    violations.push(v('RESULT_ACTUAL_MISMATCH', '结果实战着法与证据不一致'));
  }
  return { valid: violations.every((x) => !x.fatal), violations };
}

/** Task 是 LLM 之前的确定性结构；校验它的基本一致性，避免生成器自己编造。 */
export function validateTask(task: CommentaryTask, expected: EvidenceExpectation): EvidenceValidationResult {
  const base = validateEvidence(task.evidence, expected);
  const violations = [...base.violations];
  if (!Array.isArray(task.facts) || !Array.isArray(task.inferences)) {
    violations.push(v('INVALID_TASK_ARRAYS', 'facts/inferences 必须是数组'));
  }
  if (task.confidence === 'INSUFFICIENT_EVIDENCE' && task.inferences.length > 0) {
    violations.push(v('INFERENCE_WITH_INSUFFICIENT_EVIDENCE', '证据不足时不能输出可追溯推论'));
  }
  return { valid: violations.every((x) => !x.fatal), violations };
}
