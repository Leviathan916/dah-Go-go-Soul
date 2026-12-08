import type { Game } from '@gosoul/core';
import type { AnalysisEngine } from '@gosoul/engine';
import type { EvaluationReport } from '@gosoul/evaluator';
import {
  CommentaryEngine,
  buildCommentaryTask,
  classifyMoveIssue,
  analyzeStrategicContext,
  extractAnalysisEvidence,
  validateCommentaryResult,
  type AnalysisEvidence,
  type CommentaryResult,
  type CommentaryTask,
  type EvidenceValidationResult,
} from '@gosoul/commentary';
import { DEFAULT_LLM_CONFIG_PATH, loadLlmConfig, saveLlmConfig, createLlmProvider, type LlmProvider, type LlmConfig } from '@gosoul/llm-adapter';
import { unlinkSync } from 'node:fs';

export interface CommentaryExplainPayload {
  nodeId?: string;
  docEpoch?: number;
  fillMissing?: boolean;
  minVisits?: number;
}

export interface CommentaryExplainResult {
  task: CommentaryTask;
  result?: CommentaryResult;
  validation: EvidenceValidationResult;
  error?: string;
}

export interface CommentaryGamePayload {
  report?: EvaluationReport;
  docEpoch?: number;
  maxKeyMoves?: number;
}

export interface CommentaryFollowUpPayload {
  nodeId: string;
  analysisRevision: number;
  docEpoch?: number;
  priorSummary: string;
  question: string;
}

export interface CommentaryApplyPvPayload {
  nodeId: string;
  candidateGtp: string;
  analysisRevision: number;
  docEpoch?: number;
}

export interface CommentaryLlmPublicConfig {
  provider: string;
  baseUrl?: string;
  model?: string;
  enabled: boolean;
  hasKey: boolean;
}

export type VariationApplier = (input: {
  fromNodeId: string;
  moves: string[];
  name?: string;
  comment?: string;
}) => Promise<unknown>;

export class CommentaryServiceError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'CommentaryServiceError';
    this.code = code;
  }
}

const resultShapeOk = (raw: unknown): raw is CommentaryResult => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  const e = r.explanation as Record<string, unknown> | null;
  const ref = r.evidenceRef as Record<string, unknown> | null;
  return typeof r.gameId === 'string' && typeof r.nodeId === 'string'
    && typeof r.moveNumber === 'number' && typeof r.analysisRevision === 'number'
    && typeof r.actualMove === 'string' && (typeof r.recommendedMove === 'string' || r.recommendedMove === null)
    && typeof r.topic === 'string' && typeof r.severity === 'string'
    && typeof r.scope === 'string' && typeof r.confidence === 'string'
    && Array.isArray(r.limitations)
    && !!e && ['observation', 'reasoning', 'alternative', 'teachingPoint'].every((k) => typeof e[k] === 'string')
    && !!ref && ref.source === 'KataGo' && typeof ref.visits === 'number' && typeof ref.analysisRevision === 'number';
};

/**
 * 宿主侧 Commentary 门面。持有 Game/Engine，LLM 配好才启用，否则只返回确定性 task。
 */
export class CommentaryService {
  readonly engine: CommentaryEngine;
  private llm: LlmProvider | null | undefined;
  private applyVariation?: VariationApplier;
  private docEpochProvider?: () => number;

  constructor(
    readonly game: Game,
    readonly katago: AnalysisEngine,
    private readonly makeLlm: () => LlmProvider | null = () => createLlmProvider(loadLlmConfig()),
  ) {
    this.engine = new CommentaryEngine(game, katago as never);
  }

  setVariationApplier(applier: VariationApplier): void { this.applyVariation = applier; }
  setDocEpochProvider(provider: () => number): void { this.docEpochProvider = provider; }

  getLlmConfig(): CommentaryLlmPublicConfig {
    const cfg = loadLlmConfig();
    if (!cfg) return { provider: 'none', enabled: false, hasKey: false };
    return {
      provider: cfg.provider,
      ...(cfg.baseUrl ? { baseUrl: cfg.baseUrl } : {}),
      ...(cfg.model ? { model: cfg.model } : {}),
      enabled: cfg.provider !== 'mock',
      hasKey: Boolean(cfg.apiKey),
    };
  }

  saveLlmConfig(payload: { provider?: string; baseUrl?: string; model?: string; apiKey?: string; timeoutMs?: number }): CommentaryLlmPublicConfig {
    if (payload.provider === 'none') {
      try { unlinkSync(DEFAULT_LLM_CONFIG_PATH); } catch { /* 不存在 */ }
      this.llm = null;
      return { provider: 'none', enabled: false, hasKey: false };
    }
    const provider = payload.provider;
    if (provider !== 'openai' && provider !== 'anthropic' && provider !== 'gemini') {
      throw new CommentaryServiceError('INVALID_PROVIDER', 'provider 必须是 openai/anthropic/gemini/none');
    }
    const prev = loadLlmConfig();
    const cfg: LlmConfig = {
      provider,
      ...(payload.baseUrl ?? prev?.baseUrl ? { baseUrl: payload.baseUrl ?? prev?.baseUrl } : {}),
      ...(payload.model ?? prev?.model ? { model: payload.model ?? prev?.model } : {}),
      ...(payload.apiKey ?? prev?.apiKey ? { apiKey: payload.apiKey ?? prev?.apiKey } : {}),
      ...(payload.timeoutMs ?? prev?.timeoutMs ? { timeoutMs: payload.timeoutMs ?? prev?.timeoutMs } : {}),
    };
    saveLlmConfig(cfg);
    this.llm = undefined;
    return this.getLlmConfig();
  }

  async testLlm(): Promise<{ ok: boolean; provider: string; model?: string; message: string }> {
    this.llm = undefined;
    const provider = this.getLlm();
    if (!provider) return { ok: false, provider: 'none', message: '没有可用的 LLM 配置' };
    try {
      const res = await provider.completeStructured({ prompt: '只输出 JSON：{"ok":true}', maxTokens: 300 }, (raw) => {
        if (typeof raw !== 'object' || raw === null) throw new Error('不是 JSON 对象');
        return raw as { ok: boolean };
      });
      return { ok: res.value.ok === true, provider: provider.name, model: provider.model, message: '连接成功' };
    } catch (e) {
      return { ok: false, provider: provider.name, model: provider.model, message: e instanceof Error ? e.message : String(e) };
    }
  }
  private currentDocEpoch(): number | undefined { return this.docEpochProvider?.(); }

  private getLlm(): LlmProvider | null {
    if (this.llm === undefined) {
      try { this.llm = this.makeLlm(); }
      catch { this.llm = null; }
    }
    return this.llm;
  }

  private checkEpoch(expected?: number): void {
    const current = this.currentDocEpoch();
    if (expected !== undefined && current !== undefined && expected !== current) {
      throw new CommentaryServiceError('STALE_DOC_EPOCH', `docEpoch ${expected} 已过期（当前 ${current}）`);
    }
  }

  private checkRevision(expected: number): void {
    if (this.game.analysisRevision !== expected) {
      throw new CommentaryServiceError('STALE_ANALYSIS_REVISION', `analysisRevision ${expected} 已过期（当前 ${this.game.analysisRevision}）`);
    }
  }

  private promptForTask(task: CommentaryTask): string {
    const visits = task.evidence.before?.visits ?? 0;
    const evidenceRef = JSON.stringify({ source: 'KataGo', visits, analysisRevision: task.evidence.analysisRevision });
    const recommended = task.evidence.recommendedMoveGtp ? JSON.stringify(task.evidence.recommendedMoveGtp) : 'null';
    const template = `{"schemaVersion":1,"gameId":${JSON.stringify(task.evidence.gameId)},"nodeId":${JSON.stringify(task.evidence.nodeId)},"moveNumber":${task.evidence.moveNumber},"analysisRevision":${task.evidence.analysisRevision},"docEpoch":${task.evidence.docEpoch ?? 0},"topic":"MISTAKE","severity":"MISTAKE","actualMove":${JSON.stringify(task.evidence.actualMoveGtp)},"recommendedMove":${recommended},"evidenceRef":${evidenceRef},"explanation":{"observation":"...","reasoning":"...","alternative":"...","teachingPoint":"..."},"scope":"local","confidence":"MEDIUM","limitations":["..."]}`;
    return [
      '你是围棋讲解器。只能使用 task 中已有的 evidence/facts/inferences，不得新增胜率、目差、坐标、PV 或棋手信息。',
      '只输出一个 JSON 对象，不要 Markdown、不要解释、不要代码围栏。evidenceRef 必须是对象，不能是字符串。',
      '输出模板（字段必须齐全）：',
      template,
      '约束：scope 只能是 "local" 或 "global"；limitations 必须保留 task 的局限并追加“基于 KataGo 搜索估算，仅供参考，不代表绝对结论。”；evidenceRef.visits 必须等于 task.evidence.before.visits。',
      `TASK:\n${JSON.stringify(task)}`,
    ].join('\n');
  }

  private expectedFor(evidence: AnalysisEvidence) {
    return {
      gameId: evidence.gameId,
      nodeId: evidence.nodeId,
      moveNumber: evidence.moveNumber,
      player: evidence.player,
      boardSize: evidence.boardSize,
      analysisRevision: this.game.analysisRevision,
      ...(evidence.docEpoch !== undefined ? { docEpoch: evidence.docEpoch } : {}),
      minVisits: 10,
      evalCache: this.game.evalCache,
    };
  }

  async explainMove(payload: CommentaryExplainPayload = {}): Promise<CommentaryExplainResult> {
    this.checkEpoch(payload.docEpoch);
    const built = await this.engine.buildTask({
      ...(payload.nodeId ? { nodeId: payload.nodeId } : {}),
      ...(payload.docEpoch !== undefined ? { docEpoch: payload.docEpoch } : {}),
      fillMissing: payload.fillMissing ?? true,
      ...(payload.minVisits !== undefined ? { minVisits: payload.minVisits } : {}),
    });

    const llm = this.getLlm();
    if (!llm) return { task: built.task, validation: built.validation };

    try {
      const response = await llm.completeStructured({ prompt: this.promptForTask(built.task), temperature: 0.2, maxTokens: 1800 }, (raw) => {
        if (!resultShapeOk(raw)) throw new Error('LLM 返回结构不是 CommentaryResult');
        return raw;
      });
      const validation = validateCommentaryResult(response.value, built.evidence, this.expectedFor(built.evidence));
      if (!validation.valid) return { task: built.task, validation, error: 'LLM 结果未通过证据校验，已降级返回确定性 task' };
      return { task: built.task, result: response.value, validation };
    } catch (e) {
      return { task: built.task, validation: built.validation, error: e instanceof Error ? e.message : String(e) };
    }
  }

  async explainGame(payload: CommentaryGamePayload = {}): Promise<{ moves: CommentaryExplainResult[] }> {
    if (!payload.report) throw new CommentaryServiceError('REPORT_REQUIRED', 'explainGame 需要 EvaluationReport');
    const timeline = payload.report.timeline
      .filter((t) => t.color === 'B' || t.color === 'W')
      .filter((t) => t.tier === 'blunder' || t.tier === 'mistake' || t.tier === 'inaccuracy')
      .slice(0, Math.max(1, Math.min(20, payload.maxKeyMoves ?? 8)));
    const moves: CommentaryExplainResult[] = [];
    for (const t of timeline) {
      try {
        moves.push(await this.explainMove({ nodeId: t.nodeId, ...(payload.docEpoch !== undefined ? { docEpoch: payload.docEpoch } : {}), fillMissing: false }));
      } catch { /* 单点失败不影响整盘 */ }
    }
    return { moves };
  }

  async followUp(payload: CommentaryFollowUpPayload): Promise<{ answer: string; task: CommentaryTask }> {
    this.checkEpoch(payload.docEpoch);
    this.checkRevision(payload.analysisRevision);
    const node = this.game.getNode(payload.nodeId);
    if (!node) throw new CommentaryServiceError('NODE_NOT_FOUND', `节点 ${payload.nodeId} 不存在`);
    const evidence = await extractAnalysisEvidence({
      game: this.game,
      nodeId: payload.nodeId,
      ...(payload.docEpoch !== undefined ? { docEpoch: payload.docEpoch } : {}),
    });
    const issue = classifyMoveIssue({ evidence });
    const strategic = analyzeStrategicContext(evidence);
    const task = buildCommentaryTask(evidence, issue, strategic);
    const fallback = [...task.facts, ...task.inferences, ...task.limitations].join('\n');
    const llm = this.getLlm();
    if (!llm) return { answer: fallback, task };
    try {
      const res = await llm.completeStructured({
        prompt: `只基于以下事实回答追问，不得编造。\n问题：${payload.question}\n上一轮摘要：${payload.priorSummary}\n事实：\n${fallback}`,
        temperature: 0.2,
        maxTokens: 900,
      }, (raw) => {
        if (typeof raw !== 'object' || raw === null || typeof (raw as { answer?: unknown }).answer !== 'string') throw new Error('LLM 未返回 answer');
        return raw as { answer: string };
      });
      return { answer: res.value.answer, task };
    } catch {
      return { answer: fallback, task };
    }
  }

  async applyPv(payload: CommentaryApplyPvPayload): Promise<unknown> {
    this.checkEpoch(payload.docEpoch);
    this.checkRevision(payload.analysisRevision);
    if (!this.applyVariation) throw new CommentaryServiceError('APPLY_UNAVAILABLE', '变化写入器未配置');
    const evidence = await extractAnalysisEvidence({
      game: this.game,
      nodeId: payload.nodeId,
      ...(payload.docEpoch !== undefined ? { docEpoch: payload.docEpoch } : {}),
    });
    const candidate = evidence.candidates.find((c) => c.gtp === payload.candidateGtp);
    if (!candidate) throw new CommentaryServiceError('CANDIDATE_NOT_FOUND', `候选 ${payload.candidateGtp} 不在证据中`);
    if (candidate.pv.length === 0) throw new CommentaryServiceError('PV_EMPTY', `候选 ${payload.candidateGtp} 没有 PV`);
    return this.applyVariation({ fromNodeId: evidence.nodeId, moves: candidate.pv, name: `AI 讲解：${payload.candidateGtp}` });
  }
}
