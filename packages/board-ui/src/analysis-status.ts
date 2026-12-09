import type { EvalValidity } from './evaluation-guard';

/**
 * 棋盘上“为什么没有 AI 选点”必须总能给出一个可见的原因，而不是静默空白。
 * 本函数把 §6.2 的判定表落成纯函数。模式命名无关：由调用方传入 aiHidden（打谱类模式为 true）。
 */
export type EngineState = 'stopped' | 'starting' | 'ready' | 'restarting' | 'stopping' | 'failed';
export type AnalysisStatus = 'hidden' | 'failed' | 'unavailable' | 'stale' | 'analyzing' | 'partial' | 'final' | 'untrusted' | 'none';

export interface AnalysisStatusInput {
  /** 当前模式是否隐藏 AI 数据（打谱 / 防剧透） */
  aiHidden: boolean;
  engineState: EngineState;
  engineError?: string | null;
  /** 棋谱是否被信任（false 时宿主可能跳过自动分析）；未知传 undefined */
  trusted?: boolean;
  autoAnalyze: boolean;
  requestInFlight: boolean;
  lastError?: { code?: string; message: string } | null;
  validity: EvalValidity;
  isFinal?: boolean;
  visits?: number;
}

export interface AnalysisStatusView {
  status: AnalysisStatus;
  message: string;
  showCandidates: boolean;
  dim: boolean;
  /** 是否允许用户点“分析当前” */
  canRequest: boolean;
  busy: boolean;
}

const ENGINE_TEXT: Record<EngineState, string> = {
  stopped: '引擎未连接', starting: '引擎正在启动…', ready: '引擎已连接',
  restarting: '引擎正在重启…', stopping: '引擎正在停止…', failed: '引擎启动失败',
};

export function deriveAnalysisStatus(i: AnalysisStatusInput): AnalysisStatusView {
  const ready = i.engineState === 'ready';
  const hasData = i.validity === 'fresh' || i.validity === 'stale-revision';
  const view = (status: AnalysisStatus, message: string, over: Partial<AnalysisStatusView> = {}): AnalysisStatusView =>
    ({ status, message, showCandidates: false, dim: false, canRequest: ready, busy: i.requestInFlight, ...over });

  if (i.aiHidden) return view('hidden', '此模式不显示 AI 候选与胜率（防剧透）', { canRequest: false, busy: false });

  const cancelled = i.lastError?.code === 'CANCELLED' || i.lastError?.code === 'SUPERSEDED';
  if (i.lastError && !cancelled && i.validity !== 'fresh')
    return view('failed', `分析失败：${i.lastError.message}`, { showCandidates: hasData, dim: hasData });

  if (!hasData && !ready)
    return view('unavailable', `${ENGINE_TEXT[i.engineState]}${i.engineState === 'failed' && i.engineError ? `：${i.engineError}` : ''}`, { canRequest: false });

  if (i.validity === 'stale-revision')
    return view('stale', '设置已更改，当前候选已过期，需重新分析', { showCandidates: true, dim: true });

  if (i.validity === 'fresh') {
    return i.isFinal === false
      ? view('partial', `搜索中… ${i.visits ?? 0} visits`, { showCandidates: true })
      : view('final', `${i.visits ?? 0} visits · 完成`, { showCandidates: true });
  }

  if (i.requestInFlight) return view('analyzing', '正在分析…');
  if (i.trusted === false) return view('untrusted', '该棋谱来源未被信任，已跳过自动分析；可手动点「分析当前」');
  return view('none', i.autoAnalyze ? '等待分析结果…' : '自动分析已关闭，请点「分析当前」');
}
