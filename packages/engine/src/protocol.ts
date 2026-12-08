import {
  normalizeRules, pointToGtp, gtpToPoint, toPlayAt,
  type Candidate, type Evaluation, type EvaluationMetadata, type MovePoint, type PositionSpec,
} from '@gosoul/core';
import { KataGoError } from './errors';
import type { AllowMovesSpec, ReportAs } from './types';

export interface QueryParams {
  maxVisits?: number;
  includeOwnership?: boolean;
  analysisPVLen?: number;
  priority?: number;
  reportDuringSearchEvery?: number;
  overrideSettings?: Record<string, unknown>;
  allowMoves?: AllowMovesSpec[];
}

/** 构造 Analysis Engine 查询（JSON-lines 的一行） */
export function buildQuery(id: string, spec: PositionSpec, turns: number[], p: QueryParams): Record<string, unknown> {
  const seen = new Set<number>();
  for (const t of turns) {
    if (!Number.isInteger(t) || t < 0 || t > spec.moves.length) throw new KataGoError('CONFIG', `turn ${t} out of range 0..${spec.moves.length}`);
    if (seen.has(t)) throw new KataGoError('CONFIG', `duplicate turn ${t}`);
    seen.add(t);
  }
  let rules: string;
  try { rules = normalizeRules(spec.rules); }
  catch (e) { throw new KataGoError('CONFIG', (e as Error).message); }
  const body: Record<string, unknown> = {
    id,
    rules,
    komi: spec.komi,
    boardXSize: spec.size.w,
    boardYSize: spec.size.h,
    initialStones: spec.initialStones.map((s) => [s.color, pointToGtp(s.point, spec.size)]),
    initialPlayer: spec.initialPlayer,
    moves: spec.moves.map((m) => [m.color, pointToGtp(m.point, spec.size)]),
    analyzeTurns: turns,
  };
  const opt: [string, unknown][] = [
    ['maxVisits', p.maxVisits], ['includeOwnership', p.includeOwnership], ['analysisPVLen', p.analysisPVLen],
    ['priority', p.priority], ['reportDuringSearchEvery', p.reportDuringSearchEvery],
    ['overrideSettings', p.overrideSettings],
  ];
  for (const [k, v] of opt) if (v !== undefined) body[k] = v;
  if (p.allowMoves && p.allowMoves.length > 0) {
    const seen = new Set<string>();
    body.allowMoves = p.allowMoves.map((a) => {
      if (seen.has(a.player)) throw new KataGoError('CONFIG', `allowMoves only allows one entry per player (${a.player})`);
      seen.add(a.player);
      if (a.moves.length === 0) throw new KataGoError('CONFIG', 'allowMoves entry must have at least one move');
      if (a.untilDepth !== undefined && (!Number.isInteger(a.untilDepth) || a.untilDepth < 1)) {
        throw new KataGoError('CONFIG', `invalid allowMoves untilDepth: ${a.untilDepth}`);
      }
      return {
        player: a.player,
        moves: a.moves.map((m) => pointToGtp(m, spec.size)),
        untilDepth: a.untilDepth ?? 1,
      };
    });
  }
  return body;
}

export type Incoming =
  | { kind: 'analysis'; id: string; raw: Record<string, unknown> }
  | { kind: 'error'; id?: string; message: string; field?: string }
  | { kind: 'warning'; id?: string; message: string; field?: string }
  | { kind: 'action'; id: string; action: string; payload: Record<string, unknown> }
  | { kind: 'invalid'; line: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 解析 stdout 的一行。永不抛异常：无法识别的行返回 kind:'invalid' */
export function parseLine(line: string): Incoming {
  let obj: unknown;
  try { obj = JSON.parse(line); } catch { return { kind: 'invalid', line }; }
  if (!isObj(obj)) return { kind: 'invalid', line };
  const id = typeof obj.id === 'string' ? obj.id : undefined;
  if (typeof obj.error === 'string') return { kind: 'error', id, message: obj.error, field: typeof obj.field === 'string' ? obj.field : undefined };
  if (typeof obj.warning === 'string') return { kind: 'warning', id, message: obj.warning, field: typeof obj.field === 'string' ? obj.field : undefined };
  if (id !== undefined && ('moveInfos' in obj || 'rootInfo' in obj)) return { kind: 'analysis', id, raw: obj };
  if (id !== undefined && typeof obj.action === 'string') return { kind: 'action', id, action: obj.action, payload: obj };
  return { kind: 'invalid', line };
}

function num(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new KataGoError('PROTOCOL', `field ${what} is not a finite number`, v);
  return v;
}

/**
 * 把 KataGo 的原始响应换算成引擎无关的 Evaluation（统一黑方视角）。
 * 畸形响应抛 KataGoError('PROTOCOL')，由调用方绑定到对应查询，不会拖垮引擎。
 */
/** 引擎侧能提供的来源信息；未知时留空，绝不伪造。 */
export interface EvaluationSourceMeta {
  engineVersion?: string;
  modelId?: string;
  /** 缺省取当前时间；测试可注入固定值 */
  analyzedAt?: number;
}

export function normalizeAnalysis(
  raw: Record<string, unknown>,
  spec: Pick<PositionSpec, 'size' | 'moves' | 'initialPlayer' | 'komi' | 'rules'>,
  reportAs: ReportAs,
  topN?: number,
  source: EvaluationSourceMeta = {},
): Evaluation {
  const root = raw.rootInfo;
  if (!isObj(root)) throw new KataGoError('PROTOCOL', 'response has no rootInfo');
  const turn = num(raw.turnNumber, 'turnNumber');
  if (turn < 0 || turn > spec.moves.length) throw new KataGoError('PROTOCOL', `turnNumber ${turn} out of range`);
  const toPlay = toPlayAt(spec, turn);
  const reporter = root.currentPlayer === 'B' || root.currentPlayer === 'W' ? root.currentPlayer : toPlay;
  const sign = reportAs === 'BLACK' ? 1 : reportAs === 'WHITE' ? -1 : reporter === 'B' ? 1 : -1;
  const wr = (w: number) => (sign > 0 ? w : 1 - w);

  if (!Array.isArray(raw.moveInfos)) throw new KataGoError('PROTOCOL', 'response has no moveInfos');
  const candidates: Candidate[] = [];
  for (const mi of raw.moveInfos) {
    if (!isObj(mi) || typeof mi.move !== 'string') throw new KataGoError('PROTOCOL', 'bad moveInfo entry', mi);
    const move = gtpToPoint(mi.move, spec.size);
    if (move === undefined) throw new KataGoError('PROTOCOL', `bad move coordinate ${mi.move}`);
    const pv: MovePoint[] = [];
    for (const m of Array.isArray(mi.pv) ? mi.pv : []) {
      const p = typeof m === 'string' ? gtpToPoint(m, spec.size) : undefined;
      if (p === undefined) break; // PV 里出现无法解析的点：截断，保留已有部分
      pv.push(p);
    }
    if (pv.length === 0) pv.push(move);
    candidates.push({
      move, gtp: pointToGtp(move, spec.size),
      order: typeof mi.order === 'number' ? mi.order : candidates.length,
      visits: num(mi.visits, 'visits'),
      winrate: wr(num(mi.winrate, 'winrate')),
      scoreLead: sign * num(mi.scoreLead, 'scoreLead'),
      prior: typeof mi.prior === 'number' ? mi.prior : 0,
      lcb: typeof mi.lcb === 'number' ? (sign > 0 ? mi.lcb : 1 - mi.lcb) : undefined,
      pv,
    });
  }
  candidates.sort((a, b) => a.order - b.order);

  let ownership: number[] | undefined;
  if (Array.isArray(raw.ownership) && raw.ownership.length === spec.size.w * spec.size.h && raw.ownership.every((x) => typeof x === 'number')) {
    ownership = (raw.ownership as number[]).map((o) => sign * o);
  }
  const isFinal = raw.isDuringSearch !== true;
  const visits = typeof root.visits === 'number' ? root.visits : Math.max(0, ...candidates.map((c) => c.visits));
  const metadata: EvaluationMetadata = {
    perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction',
    rules: normalizeRules(spec.rules), komi: spec.komi,
    isFinal, visits, analyzedAt: source.analyzedAt ?? Date.now(),
  };
  if (source.engineVersion !== undefined && source.engineVersion !== '') metadata.engineVersion = source.engineVersion;
  if (source.modelId !== undefined && source.modelId !== '') metadata.modelId = source.modelId;

  return {
    turn, toPlay,
    visits,
    winrate: wr(num(root.winrate, 'rootInfo.winrate')),
    scoreLead: sign * num(root.scoreLead, 'rootInfo.scoreLead'),
    candidates: topN !== undefined ? candidates.slice(0, Math.max(0, topN)) : candidates,
    ownership,
    isFinal,
    size: spec.size,
    metadata,
  };
}
