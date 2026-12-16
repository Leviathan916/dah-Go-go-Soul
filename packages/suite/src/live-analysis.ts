import type { Game } from '@gosoul/core';
import { isCancelled, type AnalysisEngine } from '@gosoul/engine';
import type { AnalysisReason, LiveOptionsView, Mode, WorkbenchHost } from '@gosoul/board-ui';

export interface LiveOptions {
  /** 浏览/研究时每个局面的访问数上限 */
  maxVisits: number;
  /** 翻谱防抖（毫秒）：期间被新请求顶替的局面根本不会发给引擎 */
  debounceMs: number;
  /** 搜索中途回报间隔（秒），0 = 关闭 */
  partialEverySec: number;
  includeOwnership: boolean;
  topN: number;
}
export const DEFAULT_LIVE: LiveOptions = { maxVisits: 300, debounceMs: 120, partialEverySec: 0.5, includeOwnership: true, topN: 8 };

/**
 * 把 UI 的“我需要这个局面的评估”翻译成引擎请求：
 *  - 同一 lane（'live'）后来者胜：快速翻谱/连续落子时旧请求自动取消；
 *  - 搜索中途结果与最终结果都写入 game.evalCache，UI 订阅 game 即可看到热力圆逐步变准。
 * 实现 WorkbenchHost，可直接传给 GoWorkbench。
 *
 * 过期结果防护（整改手册任务 2）：
 *  - 请求发出时记录 game.analysisRevision 与 nodeId；
 *  - 写入缓存前要求版本未变且节点仍存在（EvalCache.setIf）；
 *  - 监听 analysisRevision 变化（贴目/规则/摆子/树结构编辑），立即取消在途请求。
 */
export class LiveAnalysisController implements WorkbenchHost {
  private opts: LiveOptions;
  private ac: AbortController | null = null;
  private revision: number;
  private automatic = false;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly game: Game,
    private readonly engine: AnalysisEngine,
    opts: Partial<LiveOptions> = {},
    private readonly hooks: { onError?: (e: unknown) => void; onReview?: () => void } = {},
  ) {
    this.opts = { ...DEFAULT_LIVE, ...opts };
    this.revision = game.analysisRevision;
    this.unsubscribe = game.subscribe(() => {
      if (game.analysisRevision !== this.revision) {
        this.revision = game.analysisRevision;
        this.cancelAnalysis();
      }
    });
  }

  requestAnalysis(req: { nodeId: string; reason: AnalysisReason; mode: Mode }): void {
    const node = this.game.getNode(req.nodeId);
    if (!node) return;
    const revision = (this.revision = this.game.analysisRevision);
    const nodeId = req.nodeId;
    const spec = this.game.exportPosition(node);
    const automatic = req.reason === 'navigate' || req.reason === 'research-move';
    const stillValid = (): boolean =>
      this.ac === ac && !ac.signal.aborted &&
      this.game.analysisRevision === revision && this.game.getNode(nodeId) !== undefined;
    const store = (ev: Parameters<Game['evalCache']['set']>[1]): void => {
      if (stillValid()) this.game.evalCache.set(nodeId, ev, { automatic });
    };
    this.ac?.abort(); // 与 lane 顶替互为保险：确保任何时刻最多一个实时请求
    this.automatic = automatic;
    const ac = (this.ac = new AbortController());
    const clear = (): void => { if (this.ac === ac) this.ac = null; };
    this.engine.analyze(spec, {
      lane: 'live',
      signal: ac.signal,
      // 落子是明确的“我要看这手”，不需要防抖；翻谱才防抖
      debounceMs: req.reason === 'navigate' ? this.opts.debounceMs : 0,
      maxVisits: this.opts.maxVisits,
      includeOwnership: this.opts.includeOwnership,
      topN: this.opts.topN,
      reportDuringSearchEvery: this.opts.partialEverySec || undefined,
      onPartial: store,
    }).then((ev) => { store(ev); clear(); }, (e) => { clear(); if (!isCancelled(e)) this.hooks.onError?.(e); });
  }

  /** 取消当前实时分析（例如用户离开棋盘/切到打谱模式） */
  cancelAutomatic(): void {
    if (this.automatic) this.cancelAnalysis();
    this.game.evalCache.invalidateAutomatic();
  }

  cancelAnalysis(): void { this.ac?.abort(); this.ac = null; }
  hasActiveAnalysis(): boolean { return !!this.ac && !this.ac.signal.aborted; }

  /** 运行时更新分析参数（实施书 §5.3）；只影响之后提交的请求 */
  setOptions(next: Partial<LiveOptionsView>): void {
    this.opts = { ...this.opts, ...next };
  }

  getOptions(): LiveOptions { return { ...this.opts }; }

  requestReview(): void { this.hooks.onReview?.(); }

  /** 取消订阅并取消在途请求；由宿主在卸载时调用。 */
  dispose(): void {
    this.unsubscribe();
    this.cancelAnalysis();
  }
}
