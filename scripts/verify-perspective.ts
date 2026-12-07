/**
 * 真实 KataGo 视角验证（整改手册任务 4）。
 *
 * 目标：用真实二进制分别以 reportAnalysisWinratesAs=BLACK / WHITE 分析两个
 * 黑白互换的对称局面，核对 winrate / scoreLead / ownership 的原始语义，
 * 并验证 normalizeAnalysis() 的归一化结果与二进制回报视角无关。
 *
 *   KATAGO_BIN=… KATAGO_MODEL=… KATAGO_CFG=… node --import tsx scripts/verify-perspective.ts
 *
 * 输出：reports/katago-perspective.md、reports/logs/perspective-raw.json
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

import { buildQuery, normalizeAnalysis } from '../packages/katago-service/src/protocol';
import type { Evaluation, PositionSpec } from '../packages/go-core/src/types';

const { KATAGO_BIN, KATAGO_MODEL, KATAGO_CFG } = process.env;
if (!KATAGO_BIN || !KATAGO_MODEL || !KATAGO_CFG) {
  console.error('请设置 KATAGO_BIN / KATAGO_MODEL / KATAGO_CFG');
  process.exit(2);
}

const VISITS = Number(process.env.KATAGO_VISITS ?? 300);
const SIZE = { w: 19, h: 19 };
const KOMI = 0; // 贴目 0，保证 A/B 是严格颜色对称的局面
const ROWS = Array.from({ length: 15 }, (_, i) => i + 2); // y = 2..16
const BLACK_COLUMN = 3; // D
const WHITE_COLUMN = 15; // Q

type ReportAs = 'BLACK' | 'WHITE';

interface Sample {
  as: ReportAs;
  position: 'A' | 'B';
  raw: Record<string, unknown>;
  normalized: Evaluation;
}

class RealEngine {
  private child: ReturnType<typeof spawn> | null = null;
  private readonly lines = new Map<string, (raw: Record<string, unknown>) => void>();
  private ready: Promise<void> = Promise.resolve();
  version = '';
  stderrTail: string[] = [];

  async start(reportAs: ReportAs): Promise<void> {
    const child = spawn(KATAGO_BIN!, [
      'analysis', '-config', KATAGO_CFG!, '-model', KATAGO_MODEL!,
      '-override-config', `reportAnalysisWinratesAs=${reportAs}`,
    ], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.child = child;

    const rl = createInterface({ input: child.stdout! });
    rl.on('line', (line) => {
      if (!line.trim()) return;
      let message: Record<string, unknown>;
      try { message = JSON.parse(line) as Record<string, unknown>; } catch { return; }
      const id = typeof message.id === 'string' ? message.id : undefined;
      if (id && message.isDuringSearch !== true && this.lines.has(id)) {
        const resolve = this.lines.get(id)!;
        this.lines.delete(id);
        resolve(message);
      }
    });
    child.stderr!.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split('\n')) {
        if (!line.trim()) continue;
        this.stderrTail.push(line);
        if (this.stderrTail.length > 30) this.stderrTail.shift();
      }
    });

    this.ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`KataGo 启动超时\n${this.stderrTail.join('\n')}`)), 180_000);
      this.send('ready-probe', { id: 'ready-probe', action: 'query_version' }, (raw) => {
        clearTimeout(timer);
        this.version = String(raw.version ?? '');
        resolve();
      });
    });
    await this.ready;
  }

  async query(id: string, spec: PositionSpec, turns: number[]): Promise<Record<string, unknown>> {
    const body = buildQuery(id, spec, turns, { maxVisits: VISITS, includeOwnership: true, analysisPVLen: 6 });
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`query ${id} timeout`)), 180_000);
      this.lines.set(id, (raw) => { clearTimeout(timer); resolve(raw); });
      this.child!.stdin!.write(`${JSON.stringify(body)}\n`);
    });
  }

  private send(id: string, payload: Record<string, unknown>, resolveNow: (raw: Record<string, unknown>) => void): void {
    this.lines.set(id, resolveNow);
    this.child!.stdin!.write(`${JSON.stringify(payload)}\n`);
  }

  async stop(): Promise<void> {
    const child = this.child;
    this.child = null;
    if (!child) return;
    child.stdin!.end();
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 5000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
    });
  }
}

function wallPosition(blackColumn: number, whiteColumn: number, next: 'B' | 'W' = 'B'): PositionSpec {
  const initialStones = [
    ...ROWS.map((y) => ({ color: 'B' as const, point: { x: blackColumn, y } })),
    ...ROWS.map((y) => ({ color: 'W' as const, point: { x: whiteColumn, y } })),
  ];
  return { size: SIZE, komi: KOMI, rules: 'chinese', initialPlayer: next, initialStones, moves: [], nodeIds: [] };
}

/** 黑棋在左、白棋在右 */
const POSITION_A = wallPosition(BLACK_COLUMN, WHITE_COLUMN, 'B');
/** 黑白互换 */
const POSITION_B = wallPosition(WHITE_COLUMN, BLACK_COLUMN, 'W'); // 颜色互换同时轮次对调，才是严格对称

type Ownership = number[];

function meanBand(ownership: Ownership, from: number, to: number): number {
  let sum = 0, n = 0;
  for (let y = 0; y < SIZE.h; y++) {
    for (let x = from; x <= to; x++) { sum += ownership[y * SIZE.w + x] ?? 0; n++; }
  }
  return n ? sum / n : 0;
}

function ownershipSummary(ownership: number[] | undefined): { left: number; right: number; sum: number } {
  if (!ownership || ownership.length !== SIZE.w * SIZE.h) return { left: 0, right: 0, sum: 0 };
  return {
    left: meanBand(ownership, 0, BLACK_COLUMN - 1),
    right: meanBand(ownership, WHITE_COLUMN + 1, SIZE.w - 1),
    sum: ownership.reduce((a, b) => a + b, 0) / ownership.length,
  };
}

function rawSummary(raw: Record<string, unknown>) {
  const root = raw.rootInfo as Record<string, number & string> | undefined;
  const moveInfos = (raw.moveInfos as Array<Record<string, unknown>> | undefined) ?? [];
  const ownership = Array.isArray(raw.ownership) ? raw.ownership as number[] : undefined;
  return {
    currentPlayer: root?.currentPlayer,
    winrate: root?.winrate,
    scoreLead: root?.scoreLead,
    visits: root?.visits,
    moves: moveInfos.slice(0, 3).map((m) => ({ move: m.move, winrate: m.winrate, scoreLead: m.scoreLead })),
    ownership: ownershipSummary(ownership),
  };
}

function normalizedSummary(ev: Evaluation) {
  return {
    currentPlayer: ev.toPlay,
    winrate: ev.winrate,
    scoreLead: ev.scoreLead,
    visits: ev.visits,
    moves: ev.candidates.slice(0, 3).map((c) => ({ move: c.gtp, winrate: c.winrate, scoreLead: c.scoreLead })),
    ownership: ownershipSummary(ev.ownership),
  };
}

async function collect(): Promise<Sample[]> {
  const samples: Sample[] = [];
  for (const as of ['BLACK', 'WHITE'] as ReportAs[]) {
    const engine = new RealEngine();
    await engine.start(as);
    for (const [position, spec] of [['A', POSITION_A], ['B', POSITION_B]] as const) {
      const raw = await engine.query(`${as}-${position}`, spec, [0]);
      const normalized = normalizeAnalysis(raw, spec, as, undefined, {
        engineVersion: engine.version, modelId: basename(KATAGO_MODEL!), analyzedAt: Date.now(),
      });
      samples.push({ as, position, raw, normalized });
    }
    await engine.stop();
  }
  return samples;
}

function fmt(value: number | undefined, digits = 3): string {
  return value === undefined ? '—' : value.toFixed(digits);
}

function main(samples: Sample[]): void {
  const find = (as: ReportAs, position: 'A' | 'B'): Sample => {
    const sample = samples.find((s) => s.as === as && s.position === position);
    if (!sample) throw new Error(`missing sample ${as}-${position}`);
    return sample;
  };

  const checks: Array<{ name: string; ok: boolean; detail: string }> = [];
  const tol = 0.03;
  const blackSide: Record<'A' | 'B', 'left' | 'right'> = { A: 'left', B: 'right' };

  const raw: Record<string, ReturnType<typeof rawSummary>> = {};
  const norm: Record<string, ReturnType<typeof normalizedSummary>> = {};
  for (const sample of samples) {
    raw[`${sample.as}-${sample.position}`] = rawSummary(sample.raw);
    norm[`${sample.as}-${sample.position}`] = normalizedSummary(sample.normalized);
  }

  // 1) 同一局面在 BLACK / WHITE 汇报视角下的原始值互为镜像
  for (const position of ['A', 'B'] as const) {
    const b = raw[`BLACK-${position}`]!;
    const w = raw[`WHITE-${position}`]!;
    checks.push({
      name: `${position}: 原始 winrate 在 BLACK/WHITE 下互补`,
      ok: Math.abs((b.winrate ?? 0) + (w.winrate ?? 0) - 1) <= tol,
      detail: `BLACK=${fmt(b.winrate)}, WHITE=${fmt(w.winrate)}`,
    });
    checks.push({
      name: `${position}: 原始 scoreLead 在 BLACK/WHITE 下互为相反数`,
      ok: Math.abs((b.scoreLead ?? 0) + (w.scoreLead ?? 0)) <= 1,
      detail: `BLACK=${fmt(b.scoreLead, 2)}, WHITE=${fmt(w.scoreLead, 2)}`,
    });
  }

  // 2) 原始 ownership：符号随汇报视角变化；按实际棋盘核对黑白领地
  for (const position of ['A', 'B'] as const) {
    const b = raw[`BLACK-${position}`]!;
    const w = raw[`WHITE-${position}`]!;
    const side = blackSide[position];
    checks.push({
      name: `${position}: BLACK 视角原始 ownership 黑方一侧为正（${side}）`,
      ok: (b.ownership[side] ?? 0) > 0 && (b.ownership[side === 'left' ? 'right' : 'left'] ?? 0) < 0,
      detail: `left=${fmt(b.ownership.left)}, right=${fmt(b.ownership.right)}`,
    });
    checks.push({
      name: `${position}: WHITE 视角原始 ownership 与 BLACK 互为相反数`,
      ok: Math.abs((b.ownership.left ?? 0) + (w.ownership.left ?? 0)) <= tol &&
        Math.abs((b.ownership.right ?? 0) + (w.ownership.right ?? 0)) <= tol,
      detail: `BLACK L/R=${fmt(b.ownership.left)}/${fmt(b.ownership.right)}, WHITE L/R=${fmt(w.ownership.left)}/${fmt(w.ownership.right)}`,
    });
  }

  // 3) 归一化后与汇报视角无关，且符合实际领地（黑方视角）
  for (const position of ['A', 'B'] as const) {
    const b = norm[`BLACK-${position}`]!;
    const w = norm[`WHITE-${position}`]!;
    const side = blackSide[position];
    checks.push({
      name: `${position}: 归一化 winrate 与汇报视角无关`,
      ok: Math.abs((b.winrate ?? 0) - (w.winrate ?? 0)) <= tol,
      detail: `BLACK=${fmt(b.winrate)}, WHITE=${fmt(w.winrate)}`,
    });
    checks.push({
      name: `${position}: 归一化 scoreLead 与汇报视角无关`,
      ok: Math.abs((b.scoreLead ?? 0) - (w.scoreLead ?? 0)) <= 1,
      detail: `BLACK=${fmt(b.scoreLead, 2)}, WHITE=${fmt(w.scoreLead, 2)}`,
    });
    checks.push({
      name: `${position}: 归一化 ownership 黑方一侧为正（${side}）`,
      ok: (b.ownership[side] ?? 0) > 0 && (b.ownership[side === 'left' ? 'right' : 'left'] ?? 0) < 0,
      detail: `left=${fmt(b.ownership.left)}, right=${fmt(b.ownership.right)}`,
    });
    checks.push({
      name: `${position}: 归一化 ownership 与汇报视角无关`,
      ok: Math.abs((b.ownership.left ?? 0) - (w.ownership.left ?? 0)) <= tol &&
        Math.abs((b.ownership.right ?? 0) - (w.ownership.right ?? 0)) <= tol,
      detail: `BLACK L/R=${fmt(b.ownership.left)}/${fmt(b.ownership.right)}, WHITE L/R=${fmt(w.ownership.left)}/${fmt(w.ownership.right)}`,
    });
  }

  // 4) 黑白互换的对称局面：归一化后应互补
  for (const as of ['BLACK', 'WHITE'] as ReportAs[]) {
    const a = norm[`${as}-A`]!;
    const b = norm[`${as}-B`]!;
    checks.push({
      name: `${as}: A/B 对称局面的归一化 winrate 互补`,
      ok: Math.abs((a.winrate ?? 0) + (b.winrate ?? 0) - 1) <= tol,
      detail: `A=${fmt(a.winrate)}, B=${fmt(b.winrate)}`,
    });
    checks.push({
      name: `${as}: A/B 对称局面的归一化 scoreLead 互为相反数`,
      ok: Math.abs((a.scoreLead ?? 0) + (b.scoreLead ?? 0)) <= 1,
      detail: `A=${fmt(a.scoreLead, 2)}, B=${fmt(b.scoreLead, 2)}`,
    });
    checks.push({
      name: `${as}: A/B 对称局面的归一化 ownership 互为相反数`,
      ok: Math.abs((a.ownership.left ?? 0) + (b.ownership.left ?? 0)) <= 0.05 &&
        Math.abs((a.ownership.right ?? 0) + (b.ownership.right ?? 0)) <= 0.05,
      detail: `A L/R=${fmt(a.ownership.left)}/${fmt(a.ownership.right)}, B L/R=${fmt(b.ownership.left)}/${fmt(b.ownership.right)}`,
    });
  }

  // 5) moveInfos：原始值镜像，归一化后与视角无关
  for (const position of ['A', 'B'] as const) {
    const bRaw = raw[`BLACK-${position}`]!;
    const wRaw = raw[`WHITE-${position}`]!;
    const bNorm = norm[`BLACK-${position}`]!;
    const wNorm = norm[`WHITE-${position}`]!;
    const common = bRaw.moves.filter((m) => wRaw.moves.some((n) => n.move === m.move));
    checks.push({
      name: `${position}: moveInfos 原始 winrate 在两种视角下互补`,
      ok: common.length > 0 && common.every((m) => {
        const counterpart = wRaw.moves.find((n) => n.move === m.move)!;
        return Math.abs((m.winrate ?? 0) + (counterpart.winrate ?? 0) - 1) <= tol;
      }),
      detail: `共同候选 ${common.length} 个`,
    });
    checks.push({
      name: `${position}: moveInfos 原始 scoreLead 在两种视角下互为相反数`,
      ok: common.length > 0 && common.every((m) => {
        const counterpart = wRaw.moves.find((n) => n.move === m.move)!;
        return Math.abs((m.scoreLead ?? 0) + (counterpart.scoreLead ?? 0)) <= 2.5;
      }),
      detail: `共同候选 ${common.length} 个（300 visits，含采样噪声）`,
    });
    checks.push({
      name: `${position}: moveInfos 归一化后与视角无关`,
      ok: common.length > 0 && common.every((m) => {
        const a = bNorm.moves.find((n) => n.move === m.move)!;
        const c = wNorm.moves.find((n) => n.move === m.move)!;
        return Math.abs((a.winrate ?? 0) - (c.winrate ?? 0)) <= tol &&
          Math.abs((a.scoreLead ?? 0) - (c.scoreLead ?? 0)) <= 2.5;
      }),
      detail: `共同候选 ${common.length} 个（目差容差 2.5）`,
    });
  }

  const engineVersion = find('BLACK', 'A').normalized.metadata.engineVersion ?? 'unknown';
  const lines: string[] = [];
  lines.push('# 真实 KataGo 视角验证报告（任务 4）\n');
  lines.push(`- 时间：${new Date().toISOString()}`);
  lines.push(`- KataGo 版本：${engineVersion}`);
  lines.push(`- 模型：${KATAGO_MODEL}`);
  lines.push(`- 配置：${KATAGO_CFG}`);
  lines.push(`- 访问数：${VISITS}；棋盘 19x19（贴目 ${KOMI}）`);
  lines.push('- 局面 A：黑墙在 D 列（左侧）、白墙在 Q 列（右侧），各 15 子（y=2..16）');
  lines.push('- 局面 B：A 的黑白互换且轮次对调（黑在右侧、白在左侧，白先）');
  lines.push('- 汇报视角：reportAnalysisWinratesAs = BLACK / WHITE');
  lines.push('- 实际领地：A 的左侧应为黑地、右侧应为白地；B 反过来。\n');

  lines.push('## 原始输出\n');
  for (const sample of samples) {
    const summary = raw[`${sample.as}-${sample.position}`]!;
    lines.push(`### ${sample.as} · 局面 ${sample.position}`);
    lines.push('\u0060\u0060\u0060json');
    lines.push(JSON.stringify(summary, null, 2));
    lines.push('\u0060\u0060\u0060');
  }

  lines.push('\n## 归一化输出（normalizeAnalysis → 黑方视角）\n');
  for (const sample of samples) {
    const summary = norm[`${sample.as}-${sample.position}`]!;
    lines.push(`### ${sample.as} · 局面 ${sample.position}`);
    lines.push('\u0060\u0060\u0060json');
    lines.push(JSON.stringify(summary, null, 2));
    lines.push('\u0060\u0060\u0060');
  }

  lines.push('\n## 校验结果\n');
  lines.push('| 检查 | 结果 | 证据 |');
  lines.push('| --- | --- | --- |');
  for (const check of checks) lines.push(`| ${check.name} | ${check.ok ? '✅' : '❌'} | ${check.detail} |`);

  const failed = checks.filter((c) => !c.ok);
  lines.push(`\n结论：${failed.length === 0
    ? '真机验证与当前归一化逻辑一致：winrate / scoreLead / ownership / moveInfos 都随 reportAnalysisWinratesAs 切换视角，normalizeAnalysis 可还原为黑方视角。'
    : `发现 ${failed.length} 项不一致，需要修正归一化逻辑。`}`);

  mkdirSync('reports/logs', { recursive: true });
  writeFileSync('reports/logs/perspective-raw.json', JSON.stringify(samples.map((s) => ({
    as: s.as, position: s.position, raw: s.raw,
  })), null, 2));
  writeFileSync('reports/katago-perspective.md', `${lines.join('\n')}\n`);
  console.log(lines.slice(-8).join('\n'));
  if (failed.length > 0) process.exitCode = 1;
}
collect().then(main).catch((error) => {
  console.error(error);
  process.exit(1);
});
