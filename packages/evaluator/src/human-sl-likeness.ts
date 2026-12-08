import { samePoint, type Evaluation, type Move, type PositionSpec } from '@gosoul/core';

export interface HumanSlProfileResult {
  profile: string;
  avgLogLikelihood: number;
  sampleCount: number;
}

export interface HumanSlLikenessReport {
  /** 各段位档位（如 rank_5d, rank_1d）的匹配度 */
  profiles: HumanSlProfileResult[];
  /** 似然度最高的策略档位（仅表示行为模型相似度，不等于实际棋力） */
  closestProfile: string | null;
  sampleCount: number;
  modelId?: string;
  confidence: 'low' | 'medium' | 'high' | 'insufficient';
}

export interface HumanSlAnalyzeEngine {
  analyze(
    spec: PositionSpec,
    opts?: {
      maxVisits?: number;
      topN?: number;
      overrideSettings?: Record<string, unknown>;
      signal?: AbortSignal;
    },
  ): Promise<Evaluation>;
}

/**
 * 计算单步着法在某 Human SL 档位评估中的策略概率与对数似然：
 * LL(r) = (1 / N) * Σ log(max(P_r(m_i), ε))
 */
export function computeHumanSlLogLikelihood(
  samples: Array<{ move: Move; eval: Evaluation }>,
  profile: string,
  epsilon = 1e-4,
): HumanSlProfileResult {
  let sumLog = 0;
  let count = 0;

  for (const { move, eval: ev } of samples) {
    if (ev.toPlay !== move.color) continue;
    const cand = ev.candidates.find((c) => samePoint(c.move, move.point));
    const prob = Math.max(cand?.prior ?? 0, epsilon);
    sumLog += Math.log(prob);
    count++;
  }

  return {
    profile,
    avgLogLikelihood: count > 0 ? sumLog / count : Number.NEGATIVE_INFINITY,
    sampleCount: count,
  };
}

/**
 * 使用真实加载了 Human SL 权重的 KataGo 引擎，按档位计算人类策略相似度。
 * 仅在 AI 教练主动诊断且 HumanSlManager 已通过内存检查加载模型时调用。
 */
export async function analyzeHumanSlLikeness(params: {
  engine: HumanSlAnalyzeEngine;
  spec: PositionSpec;
  turns: number[];
  profiles: string[];
  maxVisits?: number;
  signal?: AbortSignal;
}): Promise<HumanSlLikenessReport> {
  const { engine, spec, turns, profiles, maxVisits = 10, signal } = params;
  const results: HumanSlProfileResult[] = [];
  let modelId: string | undefined;

  for (const profile of profiles) {
    if (signal?.aborted) break;
    const samples: Array<{ move: Move; eval: Evaluation }> = [];

    for (const turn of turns) {
      if (signal?.aborted) break;
      const move = spec.moves[turn];
      if (!move) continue;
      const subSpec: PositionSpec = {
        ...spec,
        moves: spec.moves.slice(0, turn),
        nodeIds: spec.nodeIds.slice(0, turn + 1),
      };
      const ev = await engine.analyze(subSpec, {
        maxVisits,
        topN: 50,
        overrideSettings: { humanSLProfile: profile },
        signal,
      });
      if (!modelId && ev.metadata.modelId) modelId = ev.metadata.modelId;
      samples.push({ move, eval: ev });
    }

    results.push(computeHumanSlLogLikelihood(samples, profile));
  }

  results.sort((a, b) => b.avgLogLikelihood - a.avgLogLikelihood);
  const sampleCount = results[0]?.sampleCount ?? 0;
  const confidence: HumanSlLikenessReport['confidence'] =
    sampleCount >= 60 ? 'high' : sampleCount >= 30 ? 'medium' : sampleCount >= 10 ? 'low' : 'insufficient';

  return {
    profiles: results,
    closestProfile: sampleCount >= 10 ? (results[0]?.profile ?? null) : null,
    sampleCount,
    modelId,
    confidence,
  };
}
