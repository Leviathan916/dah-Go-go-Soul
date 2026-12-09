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
  buildNaturalCommentaryPrompt,
  renderNaturalFallback,
  validateNaturalStyle,
  type CommentaryDepth,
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
  depth?: CommentaryDepth;
  scoreLoss?: number;
  winrateLoss?: number;
  reliable?: boolean;
  tier?: import('@gosoul/evaluator').MoveQualityTier;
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

interface NaturalAnswer {
  observation: string;
  reasoning: string;
  alternative: string;
  teachingPoint: string;
  scope: 'local' | 'global';
  limitations: string[];
}

const naturalAnswerShapeOk = (raw: unknown): raw is NaturalAnswer => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  return ['observation', 'reasoning', 'alternative', 'teachingPoint'].every((k) => typeof r[k] === 'string')
    && (r.scope === 'local' || r.scope === 'global')
    && Array.isArray(r.limitations)
    && r.limitations.every((x) => typeof x === 'string');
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

  private assembleResult(task: CommentaryTask, answer: NaturalAnswer): CommentaryResult {
    const visits = task.evidence.before?.visits ?? 0;
    return {
      schemaVersion: 1,
      gameId: task.evidence.gameId,
      nodeId: task.evidence.nodeId,
      moveNumber: task.evidence.moveNumber,
      analysisRevision: task.evidence.analysisRevision,
      ...(task.evidence.docEpoch !== undefined ? { docEpoch: task.evidence.docEpoch } : {}),
      topic: task.topic,
      severity: task.severity,
      actualMove: task.evidence.actualMoveGtp,
      recommendedMove: task.evidence.recommendedMoveGtp,
      evidenceRef: { source: 'KataGo', visits, analysisRevision: task.evidence.analysisRevision },
      explanation: {
        observation: answer.observation,
        reasoning: answer.reasoning,
        alternative: answer.alternative,
        teachingPoint: answer.teachingPoint,
      },
      scope: answer.scope,
      confidence: task.confidence,
      limitations: [...new Set([...task.limitations, ...answer.limitations, '基于 KataGo 搜索估算，仅供参考，不代表绝对结论。'])],
    };
  }

  private fallbackResult(task: CommentaryTask, depth: CommentaryDepth): { result?: CommentaryResult; validation: EvidenceValidationResult } {
    const f = renderNaturalFallback(task, depth);
    const answer: NaturalAnswer = {
      observation: f.observation,
      reasoning: f.reasoning,
      alternative: f.alternative,
      teachingPoint: f.teachingPoint,
      scope: 'local',
      limitations: task.limitations,
    };
    const result = this.assembleResult(task, answer);
    const validation = validateCommentaryResult(result, task.evidence, this.expectedFor(task.evidence));
    return validation.valid ? { result, validation } : { validation };
  }

  async explainMove(payload: CommentaryExplainPayload = {}): Promise<CommentaryExplainResult> {
    this.checkEpoch(payload.docEpoch);
    const built = await this.engine.buildTask({
      ...(payload.nodeId ? { nodeId: payload.nodeId } : {}),
      ...(payload.docEpoch !== undefined ? { docEpoch: payload.docEpoch } : {}),
      fillMissing: payload.fillMissing ?? true,
      ...(payload.minVisits !== undefined ? { minVisits: payload.minVisits } : {}),
      ...(payload.scoreLoss !== undefined ? { scoreLoss: payload.scoreLoss } : {}),
      ...(payload.winrateLoss !== undefined ? { winrateLoss: payload.winrateLoss } : {}),
      ...(payload.reliable !== undefined ? { reliable: payload.reliable } : {}),
      ...(payload.tier !== undefined ? { tier: payload.tier } : {}),
    });

    const depth = payload.depth ?? 'amateur_dan';
    const llm = this.getLlm();
    if (!llm) {
      const fb = this.fallbackResult(built.task, depth);
      return { task: built.task, ...(fb.result ? { result: fb.result } : {}), validation: fb.validation.valid ? fb.validation : built.validation };
    }

    let lastError = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const natural = buildNaturalCommentaryPrompt({ task: built.task, depth });
        const prompt = attempt === 0
          ? natural.prompt
          : `${natural.prompt}\n\n【上一次输出未通过表达校验】${lastError}\n请换一种更自然的棋理表达，不要复读数据。`;
        const response = await llm.completeStructured({ system: natural.system, prompt, temperature: attempt === 0 ? 0.2 : 0.1, maxTokens: 1800 }, (raw) => {
          if (!naturalAnswerShapeOk(raw)) throw new Error('LLM 返回结构不是自然讲解 JSON');
          return raw;
        });
        const result = this.assembleResult(built.task, response.value);
        const text = Object.values(result.explanation).join(' ');
        const style = validateNaturalStyle(text);
        const validation = validateCommentaryResult(result, built.evidence, this.expectedFor(built.evidence));
        if (style.ok && validation.valid) return { task: built.task, result, validation };
        lastError = [...style.issues, ...validation.violations.map((x) => x.message)].join('；');
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
      }
    }

    const fb = this.fallbackResult(built.task, depth);
    return {
      task: built.task,
      ...(fb.result ? { result: fb.result } : {}),
      validation: fb.validation.valid ? fb.validation : built.validation,
      error: `LLM 讲解未通过表达/证据校验，已降级：${lastError}`,
    }
  }

  async explainGame(payload: CommentaryGamePayload = {}): Promise<{ moves: CommentaryExplainResult[] }> {
    if (!payload.report) throw new CommentaryServiceError('REPORT_REQUIRED', 'explainGame 需要 EvaluationReport');
    const all = payload.report.timeline.filter((t) => t.color === 'B' || t.color === 'W');
    const problematic = all
      .filter((t) => t.tier === 'blunder' || t.tier === 'mistake' || t.tier === 'inaccuracy')
      .sort((a, b) => {
        const wrDiff = b.winrateLoss - a.winrateLoss;
        return Math.abs(wrDiff) > 1e-6 ? wrDiff : b.scoreLoss - a.scoreLoss;
      });
    // 严格只选 KataGo 判定的问题手（恶手 / 俗手 / 疑问手），绝不把 uncertain/INFO 混入；无问题手时返回空列表。
    const timeline = problematic.slice(0, Math.max(1, Math.min(20, payload.maxKeyMoves ?? 8)));
    const moves: CommentaryExplainResult[] = [];
    for (const t of timeline) {
      try {
        moves.push(await this.explainMove({
          nodeId: t.nodeId,
          ...(payload.docEpoch !== undefined ? { docEpoch: payload.docEpoch } : {}),
          fillMissing: true,
          scoreLoss: t.scoreLoss,
          winrateLoss: t.winrateLoss,
          reliable: t.tier !== 'uncertain',
          tier: t.tier,
        }));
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
    const fallback = renderNaturalFallback(task, 'amateur_dan');
    const fallbackText = [fallback.observation, fallback.reasoning, fallback.alternative, fallback.metricsFooter].join('\n');
    const llm = this.getLlm();
    if (!llm) return { answer: fallbackText, task };
    try {
      const natural = buildNaturalCommentaryPrompt({ task, question: payload.question });
      const res = await llm.completeStructured({
        system: natural.system,
        prompt: `${natural.prompt}\n\n请只输出 JSON：{"answer":"基于上述事实回答棋友追问，不要复读数据、不要编造"}`,
        temperature: 0.2,
        maxTokens: 900,
      }, (raw) => {
        if (typeof raw !== 'object' || raw === null || typeof (raw as { answer?: unknown }).answer !== 'string') throw new Error('LLM 未返回 answer');
        return raw as { answer: string };
      });
      const answer = res.value.answer;
      if (!validateNaturalStyle(answer).ok) return { answer: fallbackText, task };
      return { answer, task };
    } catch {
      return { answer: fallbackText, task };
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
