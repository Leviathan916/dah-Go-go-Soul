import { pointToGtp, type Evaluation, type GameInfo, type GameSnapshot, type Point } from '@gosoul/core';
import {
  engineView, renderEngineHtml,
} from './engine-panel';
import type {
  AnalysisReason, EngineStatusView, LiveOptionsView, WorkbenchGame, WorkbenchHost, WorkbenchSettings,
} from './contracts';
import { escapeXml } from './geometry';
import type { Perspective } from './heat';
import { KifuGuessSession, MODE_BEHAVIOR, MODE_LABELS, MODES, type Mode } from './modes';
import { chartModel } from './render-chart';
import type { BoardViewState } from './render-board';
import {
  canonicalRule, createSettingsState, parseKomi, renderSettingsHtml, resetDraft, setDraftKomi, setDraftRules,
  SETTINGS_PRESETS, settingsViewModel, stepKomi, syncCurrent, validateSettings, applyPreset,
  type SettingsPanelState,
} from './settings-panel';
import { injectStyles } from './styles';
import {
  BoardView, ChartView, keyMoveListHtml, variationListHtml, type ReviewKeyMoveChip,
} from './views';

export type { AnalysisReason, EngineStatusView, LiveOptionsView, WorkbenchGame, WorkbenchHost, WorkbenchSettings };

export interface WorkbenchOptions {
  container: HTMLElement;
  game: WorkbenchGame;
  host?: WorkbenchHost;
  mode?: Mode;
  theme?: 'auto' | 'light' | 'dark';
}

interface LastEval { evaluation: Evaluation; revision: number }

export interface LiveViewState {
  hidden: boolean;
  status: 'none' | 'searching' | 'final' | 'stale';
  badge: string;
  winratePct: string | null;
  scoreText: string | null;
  visitsText: string | null;
  queueText: string | null;
  hint: string | null;
  stale: boolean;
}

let uidCounter = 0;
const raf: (f: () => void) => unknown = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f) => setTimeout(f, 0);
const REASON: Record<string, string> = { occupied: '该点已有棋子', suicide: '这是自杀手', ko: '打劫禁着，请先在别处走一手', superko: '全局同形再现（中国规则 2002 禁止）', 'out-of-bounds': '超出棋盘' };
export const DEFAULT_LIVE_VIEW: LiveOptionsView = { maxVisits: 300, topN: 8, includeOwnership: true, partialEverySec: 0.5, debounceMs: 120 };

const fmtInt = (n: number): string => n.toLocaleString('zh-CN');
const fmtScore = (lead: number): string => Math.abs(lead) < 0.05 ? '平分' : `${lead > 0 ? '黑' : '白'}+${Math.abs(lead).toFixed(1)}`;

/** 纯函数：实时分析卡片的展示状态（单测用） */
export function liveViewModel(input: {
  mode: Mode;
  evaluation: Evaluation | undefined;
  lastEval: LastEval | undefined;
  revision: number;
  engineState?: EngineStatusView['state'];
  live?: LiveOptionsView;
  queue?: EngineStatusView['queue'];
}): LiveViewState {
  const { mode, evaluation, lastEval, revision } = input;
  const live = input.live ?? DEFAULT_LIVE_VIEW;
  if (!MODE_BEHAVIOR[mode].showCandidates) {
    return { hidden: true, status: 'none', badge: '', winratePct: null, scoreText: null, visitsText: null, queueText: null, hint: null, stale: false };
  }
  const queue = input.queue;
  const queueText = queue ? `排队 ${queue.pending} · 计算中 ${queue.inFlight}` : null;
  const engineReady = input.engineState === undefined || input.engineState === 'ready';
  const revisionMismatch = !!evaluation && !engineReady;
  const stale = revisionMismatch || (!evaluation && !!lastEval && (lastEval.revision !== revision || !engineReady));
  const data = evaluation ?? (stale ? lastEval?.evaluation : undefined);
  if (!data) {
    return {
      hidden: false, status: 'none', badge: '暂无评估',
      winratePct: null, scoreText: null, visitsText: null, queueText,
      hint: engineReady ? '点「分析当前局面」或翻谱自动分析' : '引擎未连接，先启动引擎',
      stale: false,
    };
  }
  const final = data.isFinal === true;
  return {
    hidden: false,
    status: stale ? 'stale' : final ? 'final' : 'searching',
    badge: stale ? '旧数据 / 待更新' : final ? '已完成' : '搜索中…',
    winratePct: `${(data.winrate * 100).toFixed(1)}%`,
    scoreText: fmtScore(data.scoreLead),
    visitsText: `${fmtInt(data.visits)} / ${fmtInt(live.maxVisits)}`,
    queueText,
    hint: stale ? '规则/引擎已变，等待新结果覆盖；旧评估只作参考' : null,
    stale,
  };
}

export class GoWorkbench {
  readonly game: WorkbenchGame;
  private mode: Mode;
  private showOwnership: boolean;
  private numbers: 'off' | 'last' | 'all';
  private perspective: Perspective = 'black';
  private message = '';
  private lastRequested = '';
  private scheduled = false;
  private lastModesHtml = '';
  private lastBtnsHtml = '';
  private lastInfoHtml = '';
  private destroyed = false;
  private guess: KifuGuessSession;
  private reviewMoves: ReviewKeyMoveChip[] = [];
  private selectedKey: number | null = null;
  private focusCandidate: number | null = null;
  private engineStatus: EngineStatusView | undefined;
  private autoAnalyze = true;
  private settings: SettingsPanelState;
  private infoSig = '';
  private sourceSig = '';
  private lastEval: LastEval | undefined;
  private engineRendered: EngineStatusView | undefined;
  private engineLogsOpen = false;
  private liveAdvancedOpen = false;
  private consoleCollapsed = false;
  private readonly uid = `gw${++uidCounter}`;
  private readonly root: HTMLElement;
  private readonly boardView: BoardView;
  private readonly chartView: ChartView;
  private readonly unsubscribe: () => void;
  private unsubscribeEngine: (() => void) | undefined;
  private readonly el: Record<
    'modes' | 'btns' | 'board' | 'chart' | 'chartCard' | 'info' | 'status' | 'settings' | 'engine' | 'live' | 'topbar' | 'console' | 'consoleBtn',
    HTMLElement
  >;

  constructor(private readonly opts: WorkbenchOptions) {
    injectStyles(opts.container.ownerDocument);
    this.game = opts.game;
    this.mode = opts.mode ?? 'review';
    this.showOwnership = MODE_BEHAVIOR[this.mode].defaultOwnership;
    this.numbers = MODE_BEHAVIOR[this.mode].defaultMoveNumbers;
    this.guess = new KifuGuessSession({
      get current() {
        const s = opts.game.getSnapshot();
        return { id: s.currentId, children: s.variations.map((v) => ({ move: v.move })) };
      },
      next: (variation?: number) => opts.game.next(variation),
      evaluation: () => opts.game.getSnapshot().evaluation,
    });
    const view = opts.container.ownerDocument?.defaultView;
    this.consoleCollapsed = !!(view && typeof view.innerWidth === 'number' && view.innerWidth > 0 && view.innerWidth < 760);
    this.engineStatus = opts.host?.getEngineStatus?.();
    this.autoAnalyze = this.engineStatus?.autoAnalyze !== false;
    this.settings = createSettingsState(this.game.info, opts.host?.getSourceInfo?.());

    const root = (this.root = opts.container);
    root.classList.add('gw');
    root.tabIndex = 0;
    if (opts.theme && opts.theme !== 'auto') root.dataset.theme = opts.theme;
    root.innerHTML =
      `<div class="gw-left"><div class="gw-bar"><div class="gw-modes" role="tablist" aria-label="模式"></div><div class="gw-btns"></div></div>` +
      `<div class="gw-board"></div><div class="gw-status" role="status" aria-live="polite"></div></div>` +
      `<div class="gw-right"><div class="gw-topbar">` +
      `<span class="gw-dot" data-tone="gray" data-engine-dot aria-hidden="true"></span>` +
      `<b data-engine-label>未连接</b><span class="gw-topbar-summary" data-engine-summary></span>` +
      `<span class="gw-topbar-spacer"></span>` +
      `<button class="gw-btn" data-act="analyze-current">分析当前</button>` +
      `<button class="gw-btn" data-act="cancel-analysis" disabled>取消</button>` +
      `<label class="gw-check" title="关闭后翻谱/落子不自动请求分析"><input type="checkbox" data-act="auto-toggle" checked /> 自动</label>` +
      `<button class="gw-icon" data-act="console-toggle" aria-label="折叠控制台">⟩</button>` +
      `</div><div class="gw-console">` +
      `<div data-gw-settings></div><div data-gw-engine></div>` +
      `<div class="gw-card gw-live" data-gw-live hidden></div>` +
      `<div class="gw-card gw-chart"><p class="gw-h">胜率（实线）与目差（虚线）· 点击或拖动跳转</p><div data-chart></div></div>` +
      `<div class="gw-card gw-info"></div></div></div>`;
    const q = (s: string) => root.querySelector(s) as HTMLElement;
    this.el = {
      modes: q('.gw-modes'), btns: q('.gw-btns'), board: q('.gw-board'), chart: q('[data-chart]'), chartCard: q('.gw-chart'),
      info: q('.gw-info'), status: q('.gw-status'), settings: q('[data-gw-settings]'), engine: q('[data-gw-engine]'),
      live: q('[data-gw-live]'), topbar: q('.gw-topbar'), console: q('.gw-console'), consoleBtn: q('[data-act="console-toggle"]'),
    };

    this.boardView = new BoardView(this.el.board, { onPlay: (p) => this.onBoardPlay(p) });
    this.chartView = new ChartView(this.el.chart, (i) => {
      const entry = this.game.getSnapshot().line[i];
      if (entry) this.game.selectNode(entry.id);
    });
    root.addEventListener('click', this.onClick);
    root.addEventListener('keydown', this.onKey);
    root.addEventListener('input', this.onInput);
    root.addEventListener('change', this.onChange);
    root.addEventListener('toggle', this.onToggle, true);
    root.addEventListener('mouseover', this.onHover);
    root.addEventListener('mouseout', this.onHoverEnd);
    this.unsubscribe = this.game.subscribe(() => this.schedule());
    this.unsubscribeEngine = this.opts.host?.subscribeEngineStatus?.((status) => {
      this.engineStatus = status;
      this.autoAnalyze = status.autoAnalyze !== false;
      this.renderTopbar();
      this.renderEngine();
      this.schedule();
    });
    this.render();
    if (this.mode === 'review' || this.mode === 'research') this.maybeRequestAnalysis('navigate');
  }

  getMode(): Mode { return this.mode; }

  /** 复盘结果由宿主（batch_review_game）传入；空数组时回退到曲线上的失误标记。 */
  setReviewMoves(moves: ReviewKeyMoveChip[]): void {
    this.reviewMoves = moves;
    this.selectedKey = null;
    this.schedule();
  }

  setMode(mode: Mode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.showOwnership = MODE_BEHAVIOR[mode].defaultOwnership;
    this.numbers = MODE_BEHAVIOR[mode].defaultMoveNumbers;
    this.message = '';
    this.selectedKey = null;
    this.focusCandidate = null;
    if (mode === 'kifu') {
      this.guess.reset();
      this.opts.host?.cancelAnalysis?.(); // 打谱模式禁止后台分析剧透
    }
    this.lastRequested = '';
    this.render();
    if (MODE_BEHAVIOR[mode].autoAnalyze) this.maybeRequestAnalysis('navigate');
  }

  destroy(): void {
    this.destroyed = true;
    this.unsubscribe();
    this.unsubscribeEngine?.();
    this.root.removeEventListener('click', this.onClick);
    this.root.removeEventListener('keydown', this.onKey);
    this.root.removeEventListener('input', this.onInput);
    this.root.removeEventListener('change', this.onChange);
    this.root.removeEventListener('toggle', this.onToggle, true);
    this.root.removeEventListener('mouseover', this.onHover);
    this.root.removeEventListener('mouseout', this.onHoverEnd);
    this.boardView.destroy();
    this.chartView.destroy();
    this.root.classList.remove('gw');
    this.root.innerHTML = '';
  }

  /* ───────── 事件 ───────── */
  private readonly onClick = (e: Event) => {
    const t = (e.target as Element).closest('button[data-act]') as HTMLElement | null;
    if (!t || t.hasAttribute('disabled')) return;
    const act = t.dataset.act!;
    const g = this.game;
    switch (act) {
      case 'mode': this.setMode(t.dataset.mode as Mode); break;
      case 'first': g.goToStart(); break;
      case 'prev': g.prev(); break;
      case 'next': g.next(); break;
      case 'last': g.goToEnd(); break;
      case 'numbers': this.numbers = this.numbers === 'off' ? 'last' : this.numbers === 'last' ? 'all' : 'off'; this.schedule(); break;
      case 'ownership': this.showOwnership = !this.showOwnership; this.schedule(); break;
      case 'perspective': this.perspective = this.perspective === 'black' ? 'mover' : 'black'; this.schedule(); break;
      case 'review': this.opts.host?.requestReview?.(); this.setMessage('已请求整盘复盘…'); break;
      case 'var': g.selectNode(t.dataset.node!); break;
      case 'seek': { const en = g.getSnapshot().line[Number(t.dataset.index)]; if (en) g.selectNode(en.id); break; }
      case 'reveal': { const m = this.guess.reveal(); this.setMessage(m ? `答案：${pointToGtp(m.point, g.info.size)}` : '已经是最后一手'); break; }
      case 'reset-guess': this.guess.reset(); this.setMessage('统计已清零'); break;
      case 'key': {
        const index = Number(t.dataset.index);
        const chip = this.reviewChips(g.getSnapshot())[index];
        if (!chip) break;
        this.selectedKey = index;
        const entry = g.getSnapshot().line.find((e) => e.moveNumber === chip.moveNumber);
        if (entry) g.selectNode(entry.id);
        this.schedule();
        break;
      }
      case 'cand': this.focusCandidate = Number(t.dataset.index); this.renderLive(); this.updateBoard(); break;
      case 'cand-prev':
      case 'cand-next': {
        const n = g.getSnapshot().evaluation?.candidates.length ?? 0;
        if (n === 0) break;
        const current = this.focusCandidate ?? 0;
        this.focusCandidate = act === 'cand-next' ? (current + 1) % n : (current - 1 + n) % n;
        this.renderLive(); this.updateBoard();
        break;
      }
      case 'analyze':
      case 'analyze-current': this.requestManualAnalysis(); break;
      case 'cancel-analysis':
      case 'engine-cancel': this.opts.host?.cancelAnalysis?.(); this.setMessage('已取消当前分析'); break;
      case 'rename-var': {
        const nodeId = t.dataset.node!;
        const view = this.root.ownerDocument.defaultView as (Window & typeof globalThis) | null;
        const promptFn = view?.prompt ?? (typeof globalThis.prompt === 'function' ? globalThis.prompt : null);
        if (!promptFn) { this.setMessage('当前环境不支持重命名输入'); break; }
        const name = promptFn.call(view ?? globalThis, '分支名称', '');
        if (name !== null) g.setName?.(nodeId, name.trim());
        break;
      }
      case 'delete-var': {
        const nodeId = t.dataset.node!;
        if (g.deleteNode && g.deleteNode(nodeId) === false) this.setMessage('不能删除当前主线上的分支');
        break;
      }
      /* ── 棋局设置 ── */
      case 'settings-toggle': this.settings = { ...this.settings, collapsed: !this.settings.collapsed }; this.renderSettings(); break;
      case 'settings-preset': {
        const preset = SETTINGS_PRESETS.find((p) => p.id === t.dataset.preset);
        if (preset) { this.settings = applyPreset(this.settings, preset); this.renderSettings(); }
        break;
      }
      case 'komi-dec': this.settings = stepKomi(this.settings, -0.5); this.renderSettings(); break;
      case 'komi-inc': this.settings = stepKomi(this.settings, 0.5); this.renderSettings(); break;
      case 'settings-restore': this.settings = resetDraft(this.settings); this.renderSettings(); break;
      case 'settings-apply': void this.applySettings(); break;
      /* ── 引擎 ── */
      case 'engine-start': this.runEngine('start'); break;
      case 'engine-stop': this.runEngine('stop'); break;
      case 'engine-restart': this.runEngine('restart'); break;
      case 'engine-analyze': this.requestManualAnalysis(); break;
      case 'console-toggle': this.consoleCollapsed = !this.consoleCollapsed; this.applyConsoleState(); break;
    }
  };

  private readonly onInput = (e: Event) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset?.field === 'komi') this.settings = setDraftKomi(this.settings, t.value);
  };

  private readonly onChange = (e: Event) => {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    if ((t as HTMLElement).dataset?.field === 'komi') {
      this.settings = setDraftKomi(this.settings, (t as HTMLInputElement).value);
      this.renderSettings();
      return;
    }
    if ((t as HTMLElement).dataset?.field === 'rules') {
      this.settings = setDraftRules(this.settings, (t as HTMLSelectElement).value);
      this.renderSettings();
      return;
    }
    if ((t as HTMLElement).dataset?.act === 'auto-toggle' || (t as HTMLElement).dataset?.act === 'auto') {
      this.setAutoAnalyze((t as HTMLInputElement).checked);
      return;
    }
    const live = (t as HTMLElement).dataset?.live;
    if (live) this.applyLiveOption(live, t as HTMLInputElement);
  };

  private readonly onToggle = (e: Event) => {
    const t = e.target as HTMLElement;
    if (t.classList?.contains('gw-logs')) this.engineLogsOpen = (t as HTMLDetailsElement).open;
    if (t.classList?.contains('gw-adv')) this.liveAdvancedOpen = (t as HTMLDetailsElement).open;
  };

  private readonly onHover = (e: Event) => {
    const t = (e.target as Element).closest('[data-cand]') as HTMLElement | null;
    if (!t) return;
    const index = Number(t.dataset.cand);
    if (Number.isFinite(index) && index !== this.focusCandidate) {
      this.focusCandidate = index;
      this.updateBoard();
    }
  };

  private readonly onHoverEnd = (e: Event) => {
    const t = (e.target as Element).closest('[data-cand]') as HTMLElement | null;
    if (!t) return;
    if (this.focusCandidate !== null) { this.focusCandidate = null; this.updateBoard(); }
  };

  private readonly onKey = (e: KeyboardEvent) => {
    const target = e.target as Element | null;
    // 焦点在设置/参数输入控件里时，绝不拦截方向键（实施书 §2.3）
    if (target?.closest?.('input,textarea,select,[contenteditable="true"],[contenteditable=""]')) return;
    const g = this.game;
    const handled = ({
      ArrowLeft: () => g.prev(), ArrowRight: () => g.next(), Home: () => g.goToStart(), End: () => g.goToEnd(),
      PageUp: () => { for (let i = 0; i < 10; i++) g.prev(); }, PageDown: () => { for (let i = 0; i < 10; i++) g.next(); },
      ArrowDown: () => g.next(1),
    } as Record<string, () => unknown>)[e.key];
    if (handled) { e.preventDefault(); handled(); }
  };

  private onBoardPlay(p: Point): void {
    const b = MODE_BEHAVIOR[this.mode];
    if (!b.allowPlay) { this.setMessage('复盘模式不能落子；切换到「研究模式」可以试下变化。'); return; }
    if (this.mode === 'kifu') {
      const r = this.guess.guess(p);
      if (!r) { this.setMessage('棋谱已到末尾'); return; }
      const rank = r.guessAiRank ? `（AI 第 ${r.guessAiRank} 选）` : '';
      this.setMessage(r.correct ? `✓ 猜对了${rank}` : `✗ 不是这里${rank}，再想想，或点「看答案」`);
      return;
    }
    const r = this.game.play(p);
    if (!r.ok) { this.setMessage(`不能落子：${REASON[r.reason ?? ''] ?? r.reason ?? '非法'}`, 2500); return; }
    this.message = '';
    if (r.created) this.maybeRequestAnalysis('research-move');
  }

  private setMessage(m: string, _ms?: number): void { this.message = m; this.schedule(); }

  private requestManualAnalysis(): void {
    const snap = this.game.getSnapshot();
    if (this.engineStatus && this.engineStatus.state !== 'ready') { this.setMessage('请先启动引擎'); return; }
    if (!snap.trusted) { this.setMessage('当前分支含非法着法，不能分析'); return; }
    this.lastRequested = snap.currentId;
    const req = { nodeId: snap.currentId, reason: 'manual' as AnalysisReason, mode: this.mode };
    if (this.opts.host?.analyzeCurrent) this.opts.host.analyzeCurrent();
    else this.opts.host?.requestAnalysis?.(req);
    this.setMessage('已请求分析当前局面');
  }

  private runEngine(action: 'start' | 'stop' | 'restart'): void {
    const host = this.opts.host;
    if (!host) { this.setMessage('当前页面没有连接宿主引擎'); return; }
    if (action === 'start' && this.engineStatus && !['stopped', 'failed'].includes(this.engineStatus.state)) {
      this.setMessage('引擎已经在启动/运行中');
      return;
    }
    const fn = action === 'start' ? host.startEngine : action === 'stop' ? host.stopEngine : host.restartEngine;
    if (!fn) { this.setMessage('宿主未提供引擎控制'); return; }
    this.setMessage(action === 'start' ? '正在启动引擎…' : action === 'stop' ? '正在停止引擎…' : '正在重启引擎…');
    try {
      const ret = fn.call(host) as unknown;
      if (ret && typeof (ret as Promise<void>).then === 'function') {
        (ret as Promise<void>).catch((error) => this.setMessage(`引擎操作失败：${(error as Error).message}`));
      }
    } catch (error) {
      this.setMessage(`引擎操作失败：${(error as Error).message}`);
    }
  }

  private setAutoAnalyze(enabled: boolean): void {
    this.autoAnalyze = enabled;
    this.opts.host?.setAutoAnalyze?.(enabled);
    this.setMessage(enabled ? '自动分析已开启' : '自动分析已关闭（手动分析仍可用）');
    if (enabled) this.maybeRequestAnalysis('navigate');
  }

  private applyLiveOption(field: string, input: HTMLInputElement): void {
    const patch: Partial<LiveOptionsView> = {};
    if (field === 'includeOwnership') patch.includeOwnership = input.checked;
    else {
      const value = Number(input.value);
      if (!Number.isFinite(value) || value < 0) { this.setMessage('参数必须是数字'); return; }
      if (field === 'maxVisits') patch.maxVisits = Math.max(1, Math.round(value));
      else if (field === 'topN') patch.topN = Math.max(1, Math.round(value));
      else if (field === 'partialEverySec') patch.partialEverySec = value;
    }
    this.opts.host?.setLiveOptions?.(patch);
    this.setMessage('分析参数已更新');
  }

  private async applySettings(): Promise<void> {
    const invalid = validateSettings(this.settings);
    if (invalid) { this.settings = { ...this.settings, error: invalid }; this.renderSettings(); return; }
    const parsed = parseKomi(this.settings.draftKomi);
    if (!parsed.ok) { this.settings = { ...this.settings, error: parsed.error }; this.renderSettings(); return; }
    const target: WorkbenchSettings = { komi: parsed.value, rules: canonicalRule(this.settings.draftRules) };
    this.settings = { ...this.settings, applying: true, error: undefined };
    this.renderSettings();
    try {
      const result = await this.opts.host?.applySettings?.(target);
      if (result && result.ok === false) {
        this.settings = { ...this.settings, applying: false, error: result.error ?? '应用失败' };
        this.renderSettings();
        return;
      }
      if (!this.opts.host?.applySettings && this.game.setInfo) this.game.setInfo(target);
      const info: GameInfo = (result && result.info) ? result.info : this.game.info;
      const source = (result && result.sourceInfo) ?? this.opts.host?.getSourceInfo?.();
      const withSource = source && Number.isFinite(source.komi) && typeof source.rules === 'string'
        ? { ...this.settings, source: { komi: source.komi as number, rules: source.rules } }
        : this.settings;
      this.settings = syncCurrent({ ...withSource, applying: false, error: undefined }, info);
      this.infoSig = `${info.komi}|${info.rules}`;
      this.renderSettings();
      this.setMessage('棋局设置已应用，正在重新分析…');
      const nodeId = this.opts.game.current.id;
      this.lastRequested = nodeId;
      if (this.mode !== 'kifu') this.opts.host?.requestAnalysis?.({ nodeId, reason: 'settings', mode: this.mode });
    } catch (error) {
      this.settings = { ...this.settings, applying: false, error: (error as Error).message };
      this.renderSettings();
    }
  }

  private maybeRequestAnalysis(reason: 'navigate' | 'research-move' | 'settings' | 'manual'): void {
    const snap = this.game.getSnapshot();
    if (!snap.trusted) return; // 含非法着法的分支不请求分析，避免“貌似正常”的 AI 结果
    if (MODE_BEHAVIOR[this.mode].hideAiUntilGuess) return; // 打谱模式：猜棋前禁止后台分析剧透
    if (reason !== 'settings' && reason !== 'manual') {
      if (!this.autoAnalyze) return;
      // 引擎还没就绪时不要占用 lastRequested，否则就绪后不会再自动补分析
      if (this.engineStatus && this.engineStatus.state !== 'ready') return;
    }
    if (!MODE_BEHAVIOR[this.mode].autoAnalyze && (reason === 'navigate' || reason === 'research-move')) return;
    if (snap.currentId === this.lastRequested && reason !== 'settings' && reason !== 'manual') return;
    this.lastRequested = snap.currentId;
    if (!snap.evaluation?.isFinal || reason === 'settings' || reason === 'manual') {
      this.opts.host?.requestAnalysis?.({ nodeId: snap.currentId, reason, mode: this.mode });
    }
  }

  /* ───────── 渲染 ───────── */
  private schedule(): void {
    if (this.scheduled || this.destroyed) return;
    this.scheduled = true;
    raf(() => { this.scheduled = false; if (!this.destroyed) { this.render(); this.maybeRequestAnalysis('navigate'); } });
  }

  private boardState(s: GameSnapshot): BoardViewState {
    const b = MODE_BEHAVIOR[this.mode];
    const ev = s.evaluation;
    const all = b.showCandidates && ev ? ev.candidates : [];
    const candidates = this.focusCandidate !== null && all[this.focusCandidate] ? [all[this.focusCandidate]!] : all;
    return {
      size: s.size, board: s.board, moveOrder: s.moveOrder, lastMove: s.lastMove, koPoint: s.koPoint, nextPlayer: s.nextPlayer,
      markers: s.markers, candidates, candidatesToPlay: ev?.toPlay ?? s.nextPlayer,
      ownership: this.showOwnership && b.showCandidates ? ev?.ownership : undefined,
      showMoveNumbers: this.numbers, lastN: 8, showCoords: true, perspective: this.perspective,
      interactive: b.allowPlay && s.trusted, uid: this.uid,
    };
  }

  private updateBoard(): void { this.boardView.update(this.boardState(this.game.getSnapshot())); }

  private render(): void {
    const s = this.game.getSnapshot();
    const b = MODE_BEHAVIOR[this.mode];
    const rev = this.game.analysisRevision ?? 0;
    if (s.evaluation) this.lastEval = { evaluation: s.evaluation, revision: rev };

    const modesHtml = MODES.map((m) =>
      `<button role="tab" data-act="mode" data-mode="${m}" aria-selected="${m === this.mode}">${MODE_LABELS[m]}</button>`).join('');
    if (modesHtml !== this.lastModesHtml) { this.el.modes.innerHTML = modesHtml; this.lastModesHtml = modesHtml; }
    const hasPrev = s.currentId !== this.game.root.id, hasNext = this.game.current.children.length > 0;
    const btn = (act: string, label: string, text: string, extra = '', pressed?: boolean) =>
      `<button class="gw-btn" data-act="${act}" aria-label="${label}" title="${label}" ${pressed === undefined ? '' : `aria-pressed="${pressed}"`} ${extra}>${text}</button>`;
    const btnsHtml =
      btn('first', '回到开局', '⏮', hasPrev ? '' : 'disabled') + btn('prev', '上一手', '◀', hasPrev ? '' : 'disabled') +
      btn('next', '下一手', '▶', hasNext ? '' : 'disabled') + btn('last', '到末尾', '⏭', hasNext ? '' : 'disabled') +
      (b.showCandidates ? btn('numbers', '切换手数显示', `手数:${{ off: '无', last: '近', all: '全' }[this.numbers]}`) +
        btn('ownership', '领地显示', '领地', '', this.showOwnership) +
        btn('perspective', '切换数值视角', this.perspective === 'black' ? '黑方视角' : '行棋方视角') : '') +
      (this.opts.host?.requestReview && this.mode !== 'kifu' ? btn('review', '整盘复盘', '整盘复盘') : '');
    if (btnsHtml !== this.lastBtnsHtml) { this.el.btns.innerHTML = btnsHtml; this.lastBtnsHtml = btnsHtml; }

    this.updateBoard();
    this.el.chartCard.hidden = !b.showChart;
    if (b.showChart) this.chartView.update(chartModel(s.line, s.currentId));
    this.el.status.textContent = s.trusted ? this.message : (this.message || '⚠ 当前分支含非法着法，局面不可信，分析已停用');

    this.renderTopbar();
    this.renderLive();
    const infoHtml = this.infoHtml(s);
    if (infoHtml !== this.lastInfoHtml) { this.el.info.innerHTML = infoHtml; this.lastInfoHtml = infoHtml; }
    this.renderSettingsIfNeeded(s);
    if (this.engineStatus !== this.engineRendered) this.renderEngine();
  }

  private renderSettingsIfNeeded(s: GameSnapshot): void {
    const sig = `${s.info.komi}|${s.info.rules}`;
    const source = this.opts.host?.getSourceInfo?.();
    const sourceSig = source ? `${source.komi ?? ''}|${source.rules ?? ''}` : '';
    if (sig === this.infoSig && sourceSig === this.sourceSig) return;
    this.infoSig = sig;
    this.sourceSig = sourceSig;
    let next = syncCurrent(this.settings, s.info);
    if (source && Number.isFinite(source.komi) && typeof source.rules === 'string') {
      next = { ...next, source: { komi: source.komi as number, rules: source.rules } };
    }
    this.settings = next;
    this.renderSettings();
  }

  private renderSettings(): void {
    if (this.destroyed) return;
    const active = this.root.ownerDocument.activeElement as Element | null;
    // 用户正在输入时不要重建 DOM，避免抢焦点（§2.3）
    if (active && active.matches('input,select,textarea') && active.closest('[data-gw-settings]')) {
      const vm = settingsViewModel(this.settings);
      const dirty = this.el.settings.querySelector('.gw-dirty');
      if (dirty && vm.dirtyText) (dirty.firstElementChild as HTMLElement).textContent = vm.dirtyText;
      return;
    }
    this.el.settings.innerHTML = renderSettingsHtml(this.settings);
  }

  private renderEngine(): void {
    if (this.destroyed) return;
    this.engineRendered = this.engineStatus;
    this.el.engine.innerHTML = renderEngineHtml(this.engineStatus, { logsOpen: this.engineLogsOpen });
  }

  private renderTopbar(): void {
    const st = this.engineStatus;
    const dot = this.el.topbar.querySelector('[data-engine-dot]') as HTMLElement;
    const label = this.el.topbar.querySelector('[data-engine-label]') as HTMLElement;
    const summary = this.el.topbar.querySelector('[data-engine-summary]') as HTMLElement;
    const vm = engineView(st);
    dot.dataset.tone = st ? vm.tone : 'gray';
    label.textContent = st ? vm.label : '未连接';
    summary.textContent = st ? vm.summary : '宿主未提供引擎状态';
    const analyzeBtn = this.el.topbar.querySelector('[data-act="analyze-current"]') as HTMLButtonElement;
    const cancelBtn = this.el.topbar.querySelector('[data-act="cancel-analysis"]') as HTMLButtonElement;
    const auto = this.el.topbar.querySelector('[data-act="auto-toggle"]') as HTMLInputElement;
    const ready = !st || st.state === 'ready';
    analyzeBtn.disabled = !ready;
    analyzeBtn.title = ready ? '分析当前局面（不受自动分析开关影响）' : `引擎${vm.label}，请先启动引擎`;
    const busy = !!st && st.queue.pending + st.queue.inFlight + st.queue.delayed > 0;
    cancelBtn.disabled = !st || !ready || (!busy && this.game.getSnapshot().evaluation?.isFinal === true);
    if (auto.checked !== this.autoAnalyze) auto.checked = this.autoAnalyze;
    this.el.consoleBtn.textContent = this.consoleCollapsed ? '⟨' : '⟩';
    this.el.consoleBtn.setAttribute('aria-label', this.consoleCollapsed ? '展开控制台' : '折叠控制台');
    this.root.classList.toggle('gw-console-collapsed', this.consoleCollapsed);
  }

  private applyConsoleState(): void {
    this.root.classList.toggle('gw-console-collapsed', this.consoleCollapsed);
    this.el.consoleBtn.textContent = this.consoleCollapsed ? '⟨' : '⟩';
  }

  private renderLive(): void {
    const s = this.game.getSnapshot();
    const show = MODE_BEHAVIOR[this.mode].showCandidates;
    this.el.live.hidden = !show;
    if (!show) { this.el.live.innerHTML = ''; return; }
    const active = this.root.ownerDocument.activeElement as Element | null;
    if (active && active.closest('[data-gw-live]') && active.matches('input')) return; // 不打断参数输入
    const vm = liveViewModel({
      mode: this.mode,
      evaluation: s.evaluation,
      lastEval: this.lastEval,
      revision: this.game.analysisRevision ?? 0,
      engineState: this.engineStatus?.state,
      live: this.engineStatus?.live,
      queue: this.engineStatus?.queue,
    });
    const data = s.evaluation ?? (vm.stale ? this.lastEval?.evaluation : undefined);
    const live = this.engineStatus?.live ?? DEFAULT_LIVE_VIEW;
    const badgeTone = vm.status === 'final' ? 'done' : vm.status === 'searching' ? 'busy' : vm.status === 'stale' ? 'stale' : 'idle';
    let html = `<div class="gw-card-head"><span class="gw-card-title">实时分析</span>` +
      `<span class="gw-badge" data-tone="${badgeTone}">${escapeXml(vm.badge)}</span>` +
      `${vm.queueText ? `<span class="gw-field-hint">${escapeXml(vm.queueText)}</span>` : ''}</div>`;
    if (data) {
      html += `<div class="gw-eval"><span><span class="k">黑胜率</span><b>${escapeXml(vm.winratePct ?? '')}</b></span>` +
        `<span><span class="k">目差</span><b>${escapeXml(vm.scoreText ?? '')}</b></span>` +
        `<span><span class="k">访问</span><b>${escapeXml(vm.visitsText ?? '')}</b></span></div>`;
      if (vm.hint) html += `<div class="gw-stale-hint">${escapeXml(vm.hint)}</div>`;
      html += this.candidatesHtml(data);
    } else {
      html += `<div class="gw-live-empty">${escapeXml(vm.hint ?? '暂无评估')}</div>`;
    }
    html += `<details class="gw-adv" ${this.liveAdvancedOpen ? 'open' : ''}><summary>分析参数（高级）</summary>` +
      `<div class="gw-adv-grid">` +
      `<label>最大访问数<input type="number" min="1" step="50" data-live="maxVisits" value="${live.maxVisits}" /></label>` +
      `<label>候选着法数<input type="number" min="1" max="20" step="1" data-live="topN" value="${live.topN}" /></label>` +
      `<label>中途回报（秒）<input type="number" min="0" step="0.1" data-live="partialEverySec" value="${live.partialEverySec}" /></label>` +
      `<label class="gw-check"><input type="checkbox" data-live="includeOwnership" ${live.includeOwnership ? 'checked' : ''} /> 计算领地</label>` +
      `</div></details>`;
    this.el.live.innerHTML = html;
  }

  private candidatesHtml(ev: Evaluation): string {
    const list = ev.candidates ?? [];
    if (list.length === 0) return '';
    const mover = ev.toPlay ?? this.game.getSnapshot().nextPlayer;
    const best = list.reduce((acc, c) => {
      if (acc === null) return c.winrate;
      return mover === 'B' ? Math.max(acc, c.winrate) : Math.min(acc, c.winrate);
    }, null as number | null);
    const rows = list.slice(0, 8).map((c, i) => {
      const delta = best === null ? 0 : Math.abs(c.winrate - best) * 100;
      return `<button type="button" class="gw-cand${this.focusCandidate === i ? ' is-focus' : ''}" data-act="cand" data-index="${i}" data-cand="${i}" aria-label="候选 ${escapeXml(c.gtp)}">` +
        `<span class="gw-cand-move">${escapeXml(c.gtp)}</span>` +
        `<span class="gw-cand-wr">${(c.winrate * 100).toFixed(1)}%</span>` +
        `<span class="gw-cand-score">${escapeXml(fmtScore(c.scoreLead))}</span>` +
        `<span class="gw-cand-delta">Δ ${delta.toFixed(1)}</span>` +
        `<span class="gw-cand-visits">${fmtInt(c.visits)}</span></button>`;
    }).join('');
    return `<div class="gw-cand-title">候选着法（黑方视角）</div><div class="gw-cand-head"><span>坐标</span><span>胜率</span><span>目差</span><span>胜率差</span><span>访问</span></div>` +
      `<div class="gw-cands">${rows}</div>`;
  }

  /** 复盘关键手：优先用宿主传入的 batch_review 数据，否则用曲线标记兜底。 */
  private reviewChips(s: GameSnapshot): ReviewKeyMoveChip[] {
    if (this.reviewMoves.length > 0) return this.reviewMoves;
    return chartModel(s.line, s.currentId).marks
      .slice()
      .sort((a, b) => b.loss - a.loss)
      .slice(0, 8)
      .map((mark) => ({ moveNumber: mark.index, color: mark.color, severity: mark.severity, lossScore: mark.loss }));
  }

  private infoHtml(s: GameSnapshot): string {
    const size = s.size;
    const i = s.info;
    const who = (n: string, r: string) => escapeXml(n ? (r ? `${n} ${r}` : n) : '—');
    let html = `<div class="gw-players">● ${who(i.playerBlack, i.rankBlack)} <span class="muted">vs</span> ○ ${who(i.playerWhite, i.rankWhite)}${i.result ? ` <span class="muted">· ${escapeXml(i.result)}</span>` : ''}</div>` +
      `<div class="muted">第 ${s.moveNumber} 手 · 轮到${s.nextPlayer === 'B' ? '黑' : '白'} · 提子 黑${s.captures.B} 白${s.captures.W} · 贴目 ${i.komi}</div>`;
    if (this.mode === 'kifu') {
      const st = this.guess.stats, exp = this.guess.expected();
      html += `<p>猜一猜 <b>${exp ? (exp.color === 'B' ? '黑' : '白') : '—'}</b> 的下一手：直接点棋盘。</p>` +
        `<div class="muted">猜对 ${st.correct}/${st.attempts} · 连对 ${st.streak}（最高 ${st.bestStreak}）· 进入 AI 前三 ${st.aiTop3} 次</div>` +
        `<div class="gw-btns" style="margin-top:8px"><button class="gw-btn" data-act="reveal" ${exp ? '' : 'disabled'}>看答案</button><button class="gw-btn" data-act="reset-guess">重置统计</button></div>`;
      const last = this.guess.lastResult;
      if (last) {
        html += `<div class="gw-eval" style="margin-top:8px"><span><span class="k">上一猜</span><b>${last.correct ? '命中' : '未中'}</b></span>` +
          (last.actualAiRank ? `<span><span class="k">实战排名</span>${last.actualAiRank}</span>` : '') +
          (last.guessAiRank ? `<span><span class="k">猜测排名</span>${last.guessAiRank}</span>` : '') +
          (last.guessLoss !== undefined ? `<span><span class="k">比最佳差</span>${last.guessLoss.toFixed(1)}目</span>` : '') + `</div>`;
      }
      html += `<div class="gw-muted-hint">打谱防剧透：AI 胜率与候选点已隐藏</div>`;
    } else {
      const chips = this.reviewChips(s);
      html += keyMoveListHtml(chips, this.selectedKey);
      const selected = this.selectedKey !== null ? chips[this.selectedKey] : undefined;
      if (selected) {
        const shallow = selected.shallowLoss !== undefined
          ? `浅层 ${selected.shallowLoss.toFixed(1)} 目（${selected.shallowSeverity ?? '—'}）`
          : '';
        html += `<div class="gw-eval" style="margin-top:8px"><span><span class="k">失误对比</span><b>深度 ${selected.lossScore.toFixed(1)} 目（${escapeXml(selected.severity)}）</b></span>` +
          (shallow ? `<span><span class="k">对照</span>${escapeXml(shallow)}</span>` : '') + `</div>`;
        if (selected.reasons?.length) html += `<div class="muted">${selected.reasons.map(escapeXml).join('；')}</div>`;
      }
    }
    const branches = s.variations.map((v) => ({
      id: v.id,
      label: v.move ? `${v.move.color === 'B' ? '●' : '○'}${pointToGtp(v.move.point, size)}` : '—',
      ...(v.name ? { name: v.name } : {}),
    }));
    if (branches.length > 1 || (branches.length > 0 && MODE_BEHAVIOR[this.mode].allowBranchEdit)) {
      html += variationListHtml(branches, MODE_BEHAVIOR[this.mode].allowBranchEdit);
    }
    if (s.comment) html += `<p class="gw-h" style="margin-top:10px">注释</p><div class="gw-comment">${escapeXml(s.comment)}</div>`;
    return html;
  }
}
