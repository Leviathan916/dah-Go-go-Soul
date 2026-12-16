/**
 * 评估数据的运行时校验（整改手册任务 1.2）。
 *
 * `validateEvaluation` 把来自引擎/缓存/网络的未知 JSON 变成一个可信的
 * `Evaluation`，任何违反数据契约的输入都会抛出带字段路径的
 * `EvaluationValidationError`，而不是让 NaN、越界坐标或错误视角悄悄流入 UI 与缓存。
 *
 * 契约：
 * - 胜率在 0..1，目差为有限数字；
 * - visits 为非负整数；
 * - 棋盘尺寸一致（可由调用方传入期望尺寸）；
 * - ownership 长度 = w*h，取值 -1..1；
 * - 候选点与 PV 坐标都在棋盘内；
 * - metadata.perspective 只能是 'BLACK'，且 isFinal / visits 与评估本体一致。
 */

import type { BoardSize, Candidate, Evaluation, EvaluationMetadata, MovePoint } from './types';

export class EvaluationValidationError extends Error {
  readonly code = 'EVAL_INVALID';
  readonly path: string;

  constructor(path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = 'EvaluationValidationError';
    this.path = path;
  }
}

export interface ValidateEvaluationOptions {
  /** 期望的棋盘尺寸；提供时会校验评估里的 size 是否一致 */
  boardSize?: BoardSize;
}

type Obj = Record<string, unknown>;

function fail(path: string, message: string): never {
  throw new EvaluationValidationError(path, message);
}

function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function num(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(path, '必须是有限数字');
  return value;
}

function int(value: unknown, path: string, min: number): number {
  const n = num(value, path);
  if (!Number.isInteger(n)) fail(path, '必须是整数');
  if (n < min) fail(path, `不得小于 ${min}`);
  return n;
}

function fraction(value: unknown, path: string): number {
  const n = num(value, path);
  if (n < 0 || n > 1) fail(path, '必须在 0..1 之间');
  return n;
}

function str(value: unknown, path: string, allowEmpty = true): string {
  if (typeof value !== 'string') fail(path, '必须是字符串');
  if (!allowEmpty && value.length === 0) fail(path, '不能为空字符串');
  return value;
}

function bool(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') fail(path, '必须是布尔值');
  return value;
}

function validateSize(value: unknown, path: string): BoardSize {
  if (!isObj(value)) fail(path, '必须是 { w, h } 对象');
  const w = int(value.w, `${path}.w`, 1);
  const h = int(value.h, `${path}.h`, 1);
  return { w, h };
}

function validatePoint(value: unknown, path: string, size: BoardSize): MovePoint {
  if (value === null) return null;
  if (!isObj(value)) fail(path, '必须是坐标对象或 null（pass）');
  const x = int(value.x, `${path}.x`, 0);
  const y = int(value.y, `${path}.y`, 0);
  if (x >= size.w || y >= size.h) fail(path, `坐标 (${x}, ${y}) 超出棋盘 ${size.w}x${size.h}`);
  return { x, y };
}

function validateCandidate(value: unknown, path: string, size: BoardSize): Candidate {
  if (!isObj(value)) fail(path, '必须是对象');
  const move = validatePoint(value.move, `${path}.move`, size);
  const gtp = str(value.gtp, `${path}.gtp`, false);
  const order = num(value.order, `${path}.order`);
  const visits = int(value.visits, `${path}.visits`, 0);
  const winrate = fraction(value.winrate, `${path}.winrate`);
  const scoreLead = num(value.scoreLead, `${path}.scoreLead`);
  const prior = num(value.prior, `${path}.prior`);
  const lcb = value.lcb === undefined ? undefined : num(value.lcb, `${path}.lcb`);

  if (!Array.isArray(value.pv)) fail(`${path}.pv`, '必须是数组');
  if (value.pv.length === 0) fail(`${path}.pv`, '不能为空，至少包含候选点本身');
  const pv = value.pv.map((p, i) => validatePoint(p, `${path}.pv[${i}]`, size));

  const candidate: Candidate = { move, gtp, order, visits, winrate, scoreLead, prior, pv };
  if (lcb !== undefined) candidate.lcb = lcb;
  return candidate;
}

function validateOwnership(value: unknown, size: BoardSize): number[] {
  if (!Array.isArray(value)) fail('ownership', '必须是数组');
  const expected = size.w * size.h;
  if (value.length !== expected) fail('ownership', `长度必须是 ${expected}（${size.w}x${size.h}），实际 ${value.length}`);
  return value.map((n, i) => {
    const v = num(n, `ownership[${i}]`);
    if (v < -1 || v > 1) fail(`ownership[${i}]`, '必须在 -1..1 之间');
    return v;
  });
}

function optionalNonEmptyString(value: unknown, path: string): string | undefined {
  if (value === undefined) return undefined;
  return str(value, path, false);
}

function validateMetadata(value: unknown, evaluation: Pick<Evaluation, 'isFinal' | 'visits'>): EvaluationMetadata {
  if (!isObj(value)) fail('metadata', '必须是对象');
  if (value.perspective !== 'BLACK') fail('metadata.perspective', "必须是 'BLACK'（本项目统一黑方视角）");
  if (value.scoreUnit !== 'points') fail('metadata.scoreUnit', "必须是 'points'");
  if (value.winrateUnit !== 'fraction') fail('metadata.winrateUnit', "必须是 'fraction'");

  const rules = str(value.rules, 'metadata.rules', false);
  const komi = num(value.komi, 'metadata.komi');
  const isFinal = bool(value.isFinal, 'metadata.isFinal');
  if (isFinal !== evaluation.isFinal) fail('metadata.isFinal', '必须与评估的 isFinal 一致');
  const visits = int(value.visits, 'metadata.visits', 0);
  if (visits !== evaluation.visits) fail('metadata.visits', '必须与评估的 visits 一致');
  const analyzedAt = num(value.analyzedAt, 'metadata.analyzedAt');
  const engineVersion = optionalNonEmptyString(value.engineVersion, 'metadata.engineVersion');
  const modelId = optionalNonEmptyString(value.modelId, 'metadata.modelId');

  const metadata: EvaluationMetadata = {
    perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction',
    rules, komi, isFinal, visits, analyzedAt,
  };
  if (engineVersion !== undefined) metadata.engineVersion = engineVersion;
  if (modelId !== undefined) metadata.modelId = modelId;
  return metadata;
}

/** 校验并返回评估数据本体；失败时抛出 EvaluationValidationError。 */
export function validateEvaluation(value: unknown, options: ValidateEvaluationOptions = {}): Evaluation {
  if (!isObj(value)) fail('evaluation', '必须是对象');

  const size = validateSize(value.size, 'size');
  if (options.boardSize !== undefined) {
    if (size.w !== options.boardSize.w || size.h !== options.boardSize.h) {
      fail('size', `与期望棋盘尺寸不一致：评估为 ${size.w}x${size.h}，期望 ${options.boardSize.w}x${options.boardSize.h}`);
    }
  }

  const turn = int(value.turn, 'turn', 0);
  const toPlay = value.toPlay;
  if (toPlay !== 'B' && toPlay !== 'W') fail('toPlay', "必须是 'B' 或 'W'");
  const visits = int(value.visits, 'visits', 0);
  const winrate = fraction(value.winrate, 'winrate');
  const scoreLead = num(value.scoreLead, 'scoreLead');
  const isFinal = bool(value.isFinal, 'isFinal');

  if (!Array.isArray(value.candidates)) fail('candidates', '必须是数组');
  const candidates = value.candidates.map((c, i) => validateCandidate(c, `candidates[${i}]`, size));
  const ownership = value.ownership === undefined ? undefined : validateOwnership(value.ownership, size);
  const metadata = validateMetadata(value.metadata, { isFinal, visits });

  const evaluation: Evaluation = { turn, toPlay, visits, winrate, scoreLead, candidates, isFinal, size, metadata };
  if (ownership !== undefined) evaluation.ownership = ownership;
  return evaluation;
}
