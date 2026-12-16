/**
 * 变化图（PV）预览数据构建（纯函数）。渲染层只负责把 drawable 画出来。
 *
 * 已知坑（用 LB 标记或“逐项画子”实现时都会踩）：
 *  - pass 必须占一个序号并翻转颜色，否则 pass 之后全部颜色错位；
 *  - 非法 / 无法解析的坐标不能产生 null 点再解引用（TypeError 会让整个棋盘渲染崩掉）；
 *  - PV 落点可能在“当前已有棋子”的位置（因 PV 中途提子）或在 PV 内重复出现；
 *    不模拟提子就无法判断，保守做法是不在该点画新子，并标 uncertain。
 * 如需精确结果，注入 simulate（用 core 的规则引擎，UI 自己不实现棋规）。
 */
export type Color = 'B' | 'W';
export interface Point { x: number; y: number }
export type Stone = Color | null;
export interface BoardSize { w: number; h: number }

export type Simulate = (
  board: Stone[][], move: { color: Color; point: Point },
) => { board: Stone[][]; captured: Point[] } | null; // null = 非法着法

export type PvStepKind = 'stone' | 'pass' | 'occupied' | 'repeat' | 'invalid' | 'illegal';

export interface PvStep {
  /** 序号，1 起（pass 也占序号） */
  index: number;
  color: Color;
  gtp: string;
  point: Point | null;
  kind: PvStepKind;
  /** 仅在注入 simulate 时：这一步提掉的点 */
  captured: Point[];
}

export interface PvPreview {
  steps: PvStep[];
  /** 需要画真实棋子的步骤（kind === 'stone'） */
  drawable: PvStep[];
  /** true = 存在无法在不模拟规则时确定的步骤，界面应提示“变化图可能含提子，仅供参考” */
  uncertain: boolean;
  /** 遇到非法数据而提前截断 */
  truncated: boolean;
}

const GTP_COLUMNS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ';

export function parseGtp(token: string, size: BoardSize): Point | null | undefined {
  const t = String(token).trim().toUpperCase();
  if (t === 'PASS') return null;
  const m = /^([A-HJ-Z])(\d{1,2})$/.exec(t);
  if (!m) return undefined;
  const p = { x: GTP_COLUMNS.indexOf(m[1]!), y: size.h - Number(m[2]) };
  return p.x >= 0 && p.x < size.w && p.y >= 0 && p.y < size.h ? p : undefined;
}

export function buildPvPreview(
  pv: readonly string[] | null | undefined,
  opts: { size: BoardSize; board: Stone[][]; toPlay: Color; maxSteps?: number; simulate?: Simulate },
): PvPreview {
  const out: PvPreview = { steps: [], drawable: [], uncertain: false, truncated: false };
  if (!pv?.length) return out;
  let color: Color = opts.toPlay;
  let board = opts.board;
  const usedInPv = new Set<string>();
  const limit = Math.min(pv.length, opts.maxSteps ?? 30);

  for (let i = 0; i < limit; i++) {
    const gtp = String(pv[i]);
    const point = parseGtp(gtp, opts.size);
    const step: PvStep = { index: i + 1, color, gtp, point: point ?? null, kind: 'stone', captured: [] };

    if (point === undefined) { // 无法解析：后续颜色已不可信，截断
      step.kind = 'invalid';
      out.steps.push(step);
      out.truncated = true;
      break;
    }
    if (point === null) {
      step.kind = 'pass';
    } else if (opts.simulate) {
      const r = opts.simulate(board, { color, point });
      if (!r) { step.kind = 'illegal'; out.steps.push(step); out.truncated = true; break; }
      board = r.board;
      step.captured = r.captured;
    } else if (board[point.y]?.[point.x]) {
      step.kind = 'occupied'; out.uncertain = true;
    } else if (usedInPv.has(`${point.x},${point.y}`)) {
      step.kind = 'repeat'; out.uncertain = true;
    }
    if (point) usedInPv.add(`${point.x},${point.y}`);
    out.steps.push(step);
    color = color === 'B' ? 'W' : 'B'; // pass 也翻转颜色
  }
  if (pv.length > limit) out.truncated = true;
  out.drawable = out.steps.filter((s) => s.kind === 'stone');
  return out;
}
