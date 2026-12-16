import {
  fromKataGoRules, gtpToPoint, opposite, playMove, pointToGtp, pointToSgf, toKataGoRules, SgfUntrustedPositionError,
  type BoardSize, type Color, type Evaluation, type Game, type Move, type Point,
} from '@gosoul/core';
import type { EvaluationReport } from '@gosoul/evaluator';
import { KataGoError, isCancelled, type AnalysisEngine } from '@gosoul/engine';
import { boardAscii, ownershipAscii, stonesIn, summarizeOwnership } from './ascii';
import { computeLoss, computeLosses, pickKeyMoves, summarizeSides, type KeyMove, type MoveLoss, type Severity } from './review';
import { EvidenceCollector } from './evidence';
import { buildCoachReviewView, buildCoachUiPayload, isValidEvaluationReport } from './report-evidence';
import { TOOL_DEFINITIONS, type ToolDefinition } from './schemas';
import { validateArgs } from './validate';

export interface CoachDefaults {
  analyzeVisits: number; quickVisits: number; deepVisits: number; topN: number; keyMoves: number; pvLength: number;
}
export interface CommentaryServiceLike {
  explainMove(args: { nodeId?: string; docEpoch?: number; fillMissing?: boolean; minVisits?: number }): Promise<unknown>;
  explainGame(args: { report?: EvaluationReport; docEpoch?: number; maxKeyMoves?: number }): Promise<unknown>;
}
export interface CoachDeps { game: Game; engine: AnalysisEngine; defaults?: Partial<CoachDefaults>; commentary?: CommentaryServiceLike }
export interface ReviewProgress { phase: 'scan' | 'deepen'; done: number; total: number }
export interface ToolContext { signal?: AbortSignal; onProgress?: (p: ReviewProgress) => void }
export type ToolResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: { code: string; message: string; details?: unknown } };

export interface GoCoachTools {
  definitions: ToolDefinition[];
  /** 永不抛异常：参数错误/引擎错误都以 {ok:false} 返回 */
  call(name: string, args: unknown, ctx?: ToolContext): Promise<ToolResult>;
  /** OpenAI 兼容的 function-calling 工具列表（DeepSeek 同款格式） */
  asOpenAITools(): { type: 'function'; function: { name: string; description: string; parameters: unknown } }[];
}

const DEFAULTS: CoachDefaults = { analyzeVisits: 200, quickVisits: 50, deepVisits: 600, topN: 5, keyMoves: 8, pvLength: 8 };
const fail = (code: string, message: string, details?: unknown): ToolResult => ({ ok: false, error: { code, message, details } });
// + 0 把 -0 规整为 0（JSON 与严格比较都不应出现 -0）
const r1 = (x: number) => Math.round(x * 10) / 10 + 0;
const pct = (x: number) => r1(x * 100);
const leadText = (lead: number) => (Math.abs(lead) < 0.05 ? '接近平分' : `${lead > 0 ? '黑' : '白'}领先${Math.abs(lead).toFixed(1)}目`);
const REASON: Record<string, string> = { occupied: '该点已有棋子', suicide: '自杀手', ko: '打劫禁着（需先脱先）', superko: '全局同形再现（中国规则 2002 禁止）', 'out-of-bounds': '超出棋盘', 'no-such-node': '起点节点不存在', empty: '没有着法' };
const SEVERITY_ZH: Record<Severity, string> = { ok: '正常', inaccuracy: '小失误', mistake: '失误', blunder: '恶手' };
const gtp = (p: Point | null, size: BoardSize) => pointToGtp(p, size);

/** "D4" / "pass" / "B:D4"：颜色从 start 开始交替，显式前缀会覆盖 */
export function parseMoveTokens(tokens: string[], start: Color, size: BoardSize):
  { ok: true; moves: Move[] } | { ok: false; index: number; token: string; message: string } {
  const moves: Move[] = [];
  let color = start;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    const m = /^\s*([BWbw])\s*[:：-]\s*(\S+)\s*$/.exec(token);
    const c: Color = m ? (m[1]!.toUpperCase() as Color) : color;
    const point = gtpToPoint(m ? m[2]! : token, size);
    if (point === undefined) return { ok: false, index: i, token, message: `不是合法坐标（列字母 A-T 且无 I，行号 1-${size.h}）` };
    moves.push({ color: c, point });
    color = opposite(c);
  }
  return { ok: true, moves };
}

/** 候选点视图：相对最佳的损失按“轮到走的一方”计算 */
function candidateViews(ev: Evaluation, topK: number, pvLen: number) {
  const s = ev.toPlay === 'B' ? 1 : -1;
  const best = ev.candidates[0];
  return ev.candidates.slice(0, topK).map((c, i) => ({
    rank: i + 1,
    move: c.gtp,
    winratePctBlack: pct(c.winrate),
    scoreLeadBlack: r1(c.scoreLead),
    visits: c.visits,
    priorPct: pct(c.prior),
    scoreLossVsBest: best ? r1(Math.max(0, s * best.scoreLead - s * c.scoreLead)) : 0,
    pv: c.pv.slice(0, pvLen).map((p) => gtp(p, ev.size)),
  }));
}

function evalBrief(ev: Evaluation, topK = 3) {
  return {
    toPlay: ev.toPlay, visits: ev.visits, blackWinratePct: pct(ev.winrate), scoreLeadBlack: r1(ev.scoreLead),
    summary: leadText(ev.scoreLead), candidates: candidateViews(ev, topK, 6),
  };
}

function mapError(e: unknown): ToolResult {
  if (e instanceof SgfUntrustedPositionError) {
    return fail('INVALID_ARGUMENTS', `当前局面不可信：${e.message}。请回到非法着法之前的节点，或重新导入合法棋谱。`);
  }
  if (e instanceof KataGoError) {
    if (isCancelled(e)) return fail('CANCELLED', '分析被取消（被新的请求顶替或用户中止）');
    return fail(e.code.startsWith('ENGINE_') ? e.code : `ENGINE_${e.code}`, e.message);
  }
  return fail('INTERNAL', e instanceof Error ? e.message : String(e));
}

export function createGoCoachTools(deps: CoachDeps): GoCoachTools {
  const { game, engine, commentary } = deps;
  const d: CoachDefaults = { ...DEFAULTS, ...deps.defaults };

  /* ───────── get_current_board_state ───────── */
  async function getBoardState(a: { scope?: 'local' | 'full'; center?: string; radius?: number }): Promise<ToolResult> {
    const snap = game.getSnapshot();
    const size = snap.size;
    let center: Point = snap.lastMove?.point ?? { x: (size.w - 1) >> 1, y: (size.h - 1) >> 1 };
    if (a.center) {
      const p = gtpToPoint(a.center, size);
      if (!p) return fail('INVALID_ARGUMENTS', `无法解析坐标 ${a.center}`);
      center = p;
    }
    const full = a.scope === 'full';
    const radius = a.radius ?? 5;
    const path = game.pathTo(game.current);
    const isMainLine = path.every((n, i) => i === 0 || n.parent!.children[0] === n);
    const player = (n: string, r: string) => (n ? (r ? `${n} ${r}` : n) : '');
    const rulesInfo = (() => {
      try {
        const structured = fromKataGoRules(snap.info.rules, snap.info.komi);
        return { raw: snap.info.rules, kataGo: toKataGoRules(structured), structured, supported: true };
      } catch (e) {
        return { raw: snap.info.rules, supported: false, error: (e as Error).message };
      }
    })();
    const evidence = new EvidenceCollector(snap.moveNumber);
    evidence.board(`第 ${snap.moveNumber} 手，轮到${snap.nextPlayer === 'B' ? '黑' : '白'}走；提子 黑${snap.captures.B} 白${snap.captures.W}；${full ? '整盘' : '局部'}局面见 ascii 字段`);
    if (!snap.trusted) evidence.board('当前分支含非法着法，局面不可信，不能据此给出分析结论');
    return {
      ok: true,
      data: {
        nodeId: snap.currentId,
        moveNumber: snap.moveNumber,
        totalMovesInLine: game.lineThrough().filter((n) => n.move).length,
        nextPlayer: snap.nextPlayer,
        lastMove: snap.lastMove ? { color: snap.lastMove.color, move: gtp(snap.lastMove.point, size) } : null,
        captures: { byBlack: snap.captures.B, byWhite: snap.captures.W },
        board: { width: size.w, height: size.h },
        komi: snap.info.komi, rules: snap.info.rules, rulesInfo, handicap: snap.info.handicap,
        players: { black: player(snap.info.playerBlack, snap.info.rankBlack), white: player(snap.info.playerWhite, snap.info.rankWhite) },
        result: snap.info.result || undefined,
        comment: snap.comment ? snap.comment.slice(0, 600) : undefined,
        isMainLine,
        variations: snap.variations.map((v) => ({ nodeId: v.id, move: v.move ? `${v.move.color}:${gtp(v.move.point, size)}` : null })),
        legend: 'X=黑 O=白 .=空 +=星位 [X]=最后一手；列字母无 I，行号 1 在底部',
        scope: full ? 'full' : `local(center=${gtp(center, size)}, radius=${radius})`,
        ascii: full ? boardAscii(snap.board, size, snap.lastMove) : boardAscii(snap.board, size, snap.lastMove, { center, radius }),
        stones: stonesIn(snap.board, size, center, full ? Math.max(size.w, size.h) : radius),
        cachedEvaluation: snap.evaluation ? evalBrief(snap.evaluation) : undefined,
        trusted: snap.trusted,
        invalidMoves: snap.invalidMoves.map((m) => ({
          nodeId: m.nodeId, moveNumber: m.moveNumber, color: m.color, move: m.raw ?? null, reason: m.reason, message: m.message,
        })),
        evidence: evidence.list(),
      },
    };
  }

  /* ───────── analyze_position ───────── */
  async function analyzePosition(
    a: { moves?: string[]; maxVisits?: number; topN?: number; pvLength?: number; includeOwnership?: boolean }, ctx: ToolContext,
  ): Promise<ToolResult> {
    const size = game.info.size;
    const base = game.exportPosition(game.current);
    let spec = base;
    let hypo: Move[] = [];
    if (a.moves?.length) {
      let pos = game.positionAt(game.current);
      const parsed = parseMoveTokens(a.moves, pos.next, size);
      if (!parsed.ok) return fail('INVALID_MOVE', `第 ${parsed.index + 1} 个着法 "${parsed.token}"：${parsed.message}`, { index: parsed.index });
      for (let i = 0; i < parsed.moves.length; i++) {
        const r = playMove(pos, parsed.moves[i]!);
        if (!r.ok) return fail('INVALID_MOVE', `假设着法第 ${i + 1} 手 ${a.moves[i]} 非法：${REASON[r.reason]}`, { index: i, reason: r.reason });
        pos = r.pos;
      }
      hypo = parsed.moves;
      spec = { ...base, moves: [...base.moves, ...hypo], nodeIds: [...base.nodeIds, ...hypo.map(() => '')] };
    }
    const wantOwn = a.includeOwnership ?? true;
    const ev = await engine.analyze(spec, {
      maxVisits: a.maxVisits ?? d.analyzeVisits, topN: a.topN ?? d.topN, analysisPVLen: a.pvLength ?? d.pvLength,
      includeOwnership: wantOwn, signal: ctx.signal,
    });
    if (!hypo.length) game.evalCache.set(spec.nodeIds[spec.nodeIds.length - 1]!, ev);

    const s = ev.toPlay === 'B' ? 1 : -1;
    const sourceTurn = game.moveNumberOf(game.current) + hypo.length;
    const ownSummary = wantOwn && ev.ownership ? summarizeOwnership(ev.ownership, ev.size) : undefined;
    const evidence = new EvidenceCollector(sourceTurn);
    evidence.winrate(`黑胜率 ${pct(ev.winrate)}%，轮到${ev.toPlay === 'B' ? '黑' : '白'}走（访问 ${ev.visits}）`);
    evidence.score(`黑目差 ${r1(ev.scoreLead)} 目（已含贴目）`);
    const top = ev.candidates[0];
    if (top) {
      evidence.candidate(`AI 首选 ${top.gtp}：黑胜率 ${pct(top.winrate)}，黑目差 ${r1(top.scoreLead)}，访问 ${top.visits}`);
      if (top.pv.length) evidence.pv(`AI 主变化：${top.pv.slice(0, 6).map((p) => gtp(p, size)).join(' ')}`);
    }
    if (ownSummary) evidence.ownership(`领地估计：黑地 ${ownSummary.blackPoints} / 白地 ${ownSummary.whitePoints} / 未定 ${ownSummary.undecidedPoints} 点（概率期望，不是最终比分）`);
    return {
      ok: true,
      data: {
        perspective: '所有胜率/目差均为黑方视角：winratePctBlack=黑胜率，scoreLeadBlack>0 表示黑领先（已含贴目）',
        toPlay: ev.toPlay,
        moveNumber: game.moveNumberOf(game.current) + hypo.length,
        hypothetical: hypo.length > 0,
        hypotheticalMoves: hypo.map((m) => `${m.color}:${gtp(m.point, size)}`),
        visits: ev.visits,
        blackWinratePct: pct(ev.winrate),
        scoreLeadBlack: r1(ev.scoreLead),
        summary: leadText(ev.scoreLead),
        toPlayView: { winratePct: pct(s > 0 ? ev.winrate : 1 - ev.winrate), scoreLead: r1(s * ev.scoreLead) },
        candidates: candidateViews(ev, a.topN ?? d.topN, a.pvLength ?? d.pvLength),
        ownership: ownSummary && ev.ownership
          ? { ...ownSummary, legend: 'X/x=黑地(强/弱) O/o=白地(强/弱) .=未定', ascii: ownershipAscii(ev.ownership, ev.size) }
          : undefined,
        evidence: evidence.list(),
      },
    };
  }

  /* ───────── batch_review_game ───────── */
  async function batchReview(
    a: { quickVisits?: number; deepVisits?: number; keyMoves?: number; side?: 'both' | Color; fromMove?: number; toMove?: number; includeDecided?: boolean; annotate?: boolean },
    ctx: ToolContext,
  ): Promise<ToolResult> {
    const t0 = Date.now();
    const revision = game.analysisRevision;
    const nodeStillValid = (nodeId: string): boolean =>
      game.analysisRevision === revision && game.getNode(nodeId) !== undefined;
    const spec = game.exportLine();
    const n = spec.moves.length;
    if (n === 0) return fail('NO_MOVES', '当前棋谱没有着法可复盘');
    const from = Math.max(1, a.fromMove ?? 1), to = Math.min(n, a.toMove ?? n);
    if (from > to) return fail('INVALID_ARGUMENTS', `fromMove(${from}) 不能大于 toMove(${to})`);
    const size = spec.size;
    const side = a.side && a.side !== 'both' ? a.side : undefined;

    // 阶段一：低访问数全盘扫描（一个查询、并发出结果）
    const turns = Array.from({ length: to - from + 2 }, (_, i) => from - 1 + i);
    const scan = await engine.analyzeTurns(spec, turns, {
      maxVisits: a.quickVisits ?? d.quickVisits, lane: 'review', priority: -1, topN: 3, analysisPVLen: 6, signal: ctx.signal,
      onTurn: (_t, _e, done, total) => ctx.onProgress?.({ phase: 'scan', done, total }),
    });
    const evals: (Evaluation | undefined)[] = new Array(n + 1).fill(undefined);
    turns.forEach((t, i) => {
      evals[t] = scan[i];
      const nodeId = spec.nodeIds[t]!;
      game.evalCache.setIf(nodeId, scan[i]!, () => nodeStillValid(nodeId));
    });
    const quickLosses = computeLosses(spec, evals);

    // 阶段二：对损失最大的若干手，用高访问数重算“下之前/下之后”两个局面
    const picks = pickKeyMoves(quickLosses, { count: a.keyMoves ?? d.keyMoves, side, includeDecided: a.includeDecided });
    const deepVisits = a.deepVisits ?? d.deepVisits;
    const keyMoves: Record<string, unknown>[] = [];
    if (picks.length) {
      const need = [...new Set(picks.flatMap((p) => [p.moveNumber - 1, p.moveNumber]))].sort((x, y) => x - y);
      const deep = await engine.analyzeTurns(spec, need, {
        maxVisits: deepVisits, includeOwnership: true, priority: 5, topN: 5, analysisPVLen: 10, signal: ctx.signal,
        onTurn: (_t, _e, done, total) => ctx.onProgress?.({ phase: 'deepen', done, total }),
      });
      const deepAt = new Map<number, Evaluation>();
      need.forEach((t, i) => {
        deepAt.set(t, deep[i]!);
        const nodeId = spec.nodeIds[t]!;
        game.evalCache.setIf(nodeId, deep[i]!, () => nodeStillValid(nodeId));
      });

      // 阶段二复核：用深度评估重新计算质量并重新排序；
      // 浅层结论只作为“对照”保留，severity/排序以深度为准（任务 6.3）。
      const quickByMove = new Map(picks.map((p, index) => [p.moveNumber, { loss: p, quickOrder: index + 1 }]));
      const deepLosses = picks.map((p) => computeLoss(spec, p.moveNumber, deepAt.get(p.moveNumber - 1)!, deepAt.get(p.moveNumber)!));
      const ranked = pickKeyMoves(deepLosses, { count: picks.length, side, includeDecided: a.includeDecided, minLoss: 0 });
      ranked.forEach((l, index) => {
        const quick = quickByMove.get(l.moveNumber)!;
        const before = deepAt.get(l.moveNumber - 1)!, after = deepAt.get(l.moveNumber)!;
        const s = l.color === 'B' ? 1 : -1;
        const played = gtp(l.move.point, size);
        keyMoves.push(keyMoveView(l, quick.loss, before, after, s, played, spec.nodeIds[l.moveNumber]!, size, {
          quickOrder: quick.quickOrder, deepOrder: index + 1,
        }));
      });
      if (a.annotate && game.analysisRevision === revision) {
        for (const k of keyMoves) {
          const node = game.getNode(k.nodeId as string);
          if (!node) continue;
          const best = (k.recommended as { move: string }[])[0]?.move ?? '?';
          const text = `[AI复盘] 第${k.moveNumber}手 ${k.color === 'B' ? '黑' : '白'}${k.played}：${SEVERITY_ZH[k.severity as Severity]}，损失约${k.lossScore}目；推荐 ${best}`;
          game.setComment(node.id, node.comment ? `${node.comment}\n\n${text}` : text);
        }
      }
    }

    const rangeLosses = quickLosses.filter((l) => l.moveNumber >= from && l.moveNumber <= to);
    const sides = summarizeSides(rangeLosses);
    const stride = Math.max(1, Math.ceil(turns.length / 30));
    const curve = turns.filter((t, i) => i % stride === 0 || t === to).map((t) => ({
      move: t, blackWinratePct: pct(evals[t]!.winrate), scoreLeadBlack: r1(evals[t]!.scoreLead),
    }));
    const finalEv = evals[to]!;
    return {
      ok: true,
      data: {
        perspective: '曲线与终局判断为黑方视角；keyMoves 中 moverView 为“该手行棋方”视角',
        range: { fromMove: from, toMove: to, totalMoves: n },
        visits: { quick: a.quickVisits ?? d.quickVisits, deep: deepVisits },
        verdict: { blackWinratePct: pct(finalEv.winrate), scoreLeadBlack: r1(finalEv.scoreLead), summary: leadText(finalEv.scoreLead) },
        sides: { black: sides.B, white: sides.W, note: '双方统计基于阶段一低访问数扫描，数字偏粗，仅用于比较与定位' },
        keyMoves,
        curveSampled: curve,
        thresholds: '损失目数：≥1 小失误，≥3 失误，≥6 恶手；关键手按多信号（目差/胜率/候选点/先手权/领地翻转）排序并经深度复核；胜负已定后的损失不计入关键手',
        elapsedMs: Date.now() - t0,
      },
    };
  }

  function keyMoveView(
    l: KeyMove, quick: MoveLoss, before: Evaluation, after: Evaluation, s: number, played: string, nodeId: string, size: BoardSize,
    order: { quickOrder: number; deepOrder: number },
  ) {
    const overturned = quick.severity !== l.severity || order.quickOrder !== order.deepOrder;
    return {
      moveNumber: l.moveNumber, nodeId, color: l.color, played,
      severity: l.severity, severityText: SEVERITY_ZH[l.severity], decided: l.decided,
      lossScore: r1(l.lossScore), lossWinratePct: pct(l.lossWinrate), quickLossScore: r1(quick.lossScore),
      quality: {
        scoreLoss: r1(l.quality.scoreLoss),
        winrateLossPct: pct(l.quality.winrateLoss),
        decided: l.quality.decided,
        severityByScore: l.quality.severityByScore,
        educationalImportance: l.quality.educationalImportance,
        evidence: l.quality.evidence.map((e) => ({ code: e.code, detail: e.detail, value: e.value })),
      },
      reasons: l.reasons,
      ranking: {
        quickOrder: order.quickOrder,
        deepOrder: order.deepOrder,
        overturned,
        note: overturned
          ? '深度分析推翻了浅层结论：severity 与排序以深度结果为准，shallow 仅作对照'
          : '深度分析维持浅层结论',
      },
      shallow: {
        severity: quick.severity,
        severityText: SEVERITY_ZH[quick.severity],
        lossScore: r1(quick.lossScore),
        lossWinratePct: pct(quick.lossWinrate),
        educationalImportance: quick.quality.educationalImportance,
      },
      evidence: (() => {
        const sourceTurn = l.moveNumber;
        const evidence = new EvidenceCollector(sourceTurn);
        evidence.winrate(`行棋方胜率 ${pct(l.moverWinrateBefore)}% → ${pct(l.moverWinrateAfter)}%（下降 ${pct(l.lossWinrate)}%）`);
        evidence.score(`行棋方目差 ${r1(l.moverScoreBefore)} → ${r1(l.moverScoreAfter)} 目（损失 ${r1(l.lossScore)} 目）`);
        const rankEvidence = l.quality.evidence.find((e) => e.code === 'candidate-rank');
        const best = before.candidates[0];
        if (best && rankEvidence) evidence.candidate(`实战 ${played} 在候选第 ${rankEvidence.value} 名；AI 首选 ${best.gtp}（访问 ${best.visits}）`);
        else if (best) evidence.candidate(`AI 首选 ${best.gtp}（访问 ${best.visits}）`);
        if (best?.pv.length) evidence.pv(`AI 主变化：${best.pv.slice(0, 6).map((p) => gtp(p, size)).join(' ')}`);
        const flip = l.quality.evidence.find((e) => e.code === 'territory-flip');
        if (flip) evidence.ownership(`落子附近 ownership 翻转约 ${r1(flip.value)} 点；是否涉及棋块死活需结合变化图确认，不能仅凭 ownership 下结论`);
        return evidence.list();
      })(),
      playedWasTopChoice: before.candidates[0]?.gtp === played,
      moverView: {
        scoreBefore: r1(l.moverScoreBefore), scoreAfter: r1(l.moverScoreAfter),
        winrateBeforePct: pct(l.moverWinrateBefore), winrateAfterPct: pct(l.moverWinrateAfter),
      },
      recommended: before.candidates.slice(0, 3).map((c) => ({
        move: c.gtp, moverScore: r1(s * c.scoreLead), moverWinratePct: pct(s > 0 ? c.winrate : 1 - c.winrate),
        isPlayed: c.gtp === played, pv: c.pv.slice(0, 6).map((p) => gtp(p, size)),
      })),
      expectedContinuation: (after.candidates[0]?.pv ?? []).slice(0, 6).map((p) => gtp(p, size)),
    };
  }

  /* ───────── apply_variation_branch ───────── */
  async function applyBranch(a: { moves: string[]; fromNodeId?: string; fromMoveNumber?: number; comment?: string; name?: string; select?: boolean }): Promise<ToolResult> {
    const size = game.info.size;
    let from = game.current;
    if (a.fromNodeId !== undefined) {
      const n = game.getNode(a.fromNodeId);
      if (!n) return fail('NOT_FOUND', `节点 ${a.fromNodeId} 不存在`);
      from = n;
    } else if (a.fromMoveNumber !== undefined) {
      const n = game.lineThrough().find((x) => game.moveNumberOf(x) === a.fromMoveNumber);
      if (!n) return fail('NOT_FOUND', `当前主线上没有第 ${a.fromMoveNumber} 手`);
      from = n;
    }
    const startColor = game.positionAt(from).next;
    const parsed = parseMoveTokens(a.moves, startColor, size);
    if (!parsed.ok) return fail('INVALID_MOVE', `第 ${parsed.index + 1} 个着法 "${parsed.token}"：${parsed.message}`, { index: parsed.index });
    const r = game.addBranch(from.id, parsed.moves, { comment: a.comment, name: a.name, select: a.select });
    if (!r.ok) return fail('INVALID_MOVE', `第 ${r.index + 1} 手 ${a.moves[r.index] ?? ''} 非法：${REASON[r.reason] ?? r.reason}；分支未写入`, { index: r.index, reason: r.reason });
    const startNo = game.moveNumberOf(from);
    const evidence = new EvidenceCollector(startNo);
    evidence.pv(`变化图（第${startNo + 1}手起）：${parsed.moves.map((m) => `${m.color}:${gtp(m.point, size)}`).join(' ')}`);
    return {
      ok: true,
      data: {
        fromNodeId: from.id,
        fromMoveNumber: startNo,
        branchNodeIds: r.nodes.map((n) => n.id),
        reusedExistingMoves: r.reused,
        endNodeId: r.last.id,
        selected: a.select !== false,
        text: `已写入变化图（第${startNo + 1}手起）：${parsed.moves.map((m) => `${m.color}:${gtp(m.point, size)}`).join(' ')}`,
        sgf: '(' + parsed.moves.map((m) => `;${m.color}[${pointToSgf(m.point)}]`).join('') + ')',
        evidence: evidence.list(),
      },
    };
  }

  /* ───────── review_evaluation_report ───────── */
  async function reviewEvaluationReport(a: { report: unknown; maxKeyMoves?: number }): Promise<ToolResult> {
    if (!isValidEvaluationReport(a.report)) {
      return fail('INVALID_ARGUMENTS', 'report 不是合法的 EvaluationReport（缺少 gameId / timeline / byPhase / strength / provenance）');
    }
    const view = buildCoachReviewView(a.report, { maxKeyMoves: a.maxKeyMoves });
    const ui = buildCoachUiPayload(view);
    return {
      ok: true,
      data: {
        view,
        text: ui.paragraphs.join('\n\n'),
        caveats: ui.caveats,
        ui,
      },
    };
  }

  async function explainMoveWithEvidence(a: { nodeId?: string; docEpoch?: number; fillMissing?: boolean; minVisits?: number }): Promise<ToolResult> {
    if (!commentary) return fail('COMMENTARY_UNAVAILABLE', 'CommentaryService 未启用');
    const data = await commentary.explainMove({
      ...(a.nodeId ? { nodeId: a.nodeId } : {}),
      ...(a.docEpoch !== undefined ? { docEpoch: a.docEpoch } : {}),
      ...(a.fillMissing !== undefined ? { fillMissing: a.fillMissing } : {}),
      ...(a.minVisits !== undefined ? { minVisits: a.minVisits } : {}),
    });
    return { ok: true, data: data as Record<string, unknown> };
  }

  async function explainGameCommentary(a: { report: unknown; docEpoch?: number; maxKeyMoves?: number }): Promise<ToolResult> {
    if (!commentary) return fail('COMMENTARY_UNAVAILABLE', 'CommentaryService 未启用');
    if (!isValidEvaluationReport(a.report)) return fail('INVALID_ARGUMENTS', 'report 不是合法的 EvaluationReport');
    const data = await commentary.explainGame({
      report: a.report,
      ...(a.docEpoch !== undefined ? { docEpoch: a.docEpoch } : {}),
      ...(a.maxKeyMoves !== undefined ? { maxKeyMoves: a.maxKeyMoves } : {}),
    });
    return { ok: true, data: data as Record<string, unknown> };
  }

  const handlers: Record<string, (args: never, ctx: ToolContext) => Promise<ToolResult>> = {
    get_current_board_state: getBoardState as never,
    analyze_position: analyzePosition as never,
    batch_review_game: batchReview as never,
    apply_variation_branch: applyBranch as never,
    review_evaluation_report: reviewEvaluationReport as never,
    explain_move_with_evidence: explainMoveWithEvidence as never,
    explain_game_commentary: explainGameCommentary as never,
  };

  return {
    definitions: TOOL_DEFINITIONS,
    async call(name, args, ctx = {}) {
      const def = TOOL_DEFINITIONS.find((t) => t.name === name);
      if (!def) return fail('UNKNOWN_TOOL', `未知工具 ${name}`);
      let input: unknown = args ?? {};
      if (typeof input === 'string') { // 部分模型把参数当 JSON 字符串传
        try { input = input.trim() ? JSON.parse(input) : {}; } catch { return fail('INVALID_ARGUMENTS', '参数不是合法 JSON'); }
      }
      const errs = validateArgs(def.inputSchema, input);
      if (errs.length) return fail('INVALID_ARGUMENTS', errs.join('；'), errs);
      try { return await handlers[name]!(input as never, ctx); } catch (e) { return mapError(e); }
    },
    asOpenAITools: () => TOOL_DEFINITIONS.map((t) => ({ type: 'function' as const, function: { name: t.name, description: t.description, parameters: t.inputSchema } })),
  };
}

/** 把工具结果序列化成给 LLM 的 tool message 内容 */
export const toolResultToText = (r: ToolResult): string => JSON.stringify(r.ok ? r.data : { error: r.error });
