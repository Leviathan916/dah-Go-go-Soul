import { NavigationWindows } from './navigation-windows';
/**
 * 宿主侧 RPC 实现：唯一权威棋局 + 引擎 + 教练工具。
 * 前端永远拿不到引擎对象，只能通过请求/事件访问。
 */
import * as crypto from 'node:crypto';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installTsumegoPack, listInstalledTsumegoPacks, type TsumegoPackManifest } from '@gosoul/deploy';
import { fetchAndAdaptKifu } from '@gosoul/kifu-adapter';
import { Game, normalizeRules, resolveGameRules, type GameInfo } from '@gosoul/core';
import type { Mode } from '@gosoul/board-ui';
import { isCancelled, type EngineState, type KataGoEngine } from '@gosoul/engine';
import type { GoCoachTools } from '@gosoul/coach';
import type { GameLibrary } from '../library';
import type { DeployService } from '../deploy-service';
import { ReviewReportError, ReviewReportService } from '../review-report';
import type { CommentaryService } from '../commentary-service';
import {
  fail, ok, type GoRpcEvent, type GoRpcRequest, type GoRpcResponse, type RpcPollHostLike,
} from '@gosoul/dsh-adapter';

import type {
  AnalyzePayload, AnalyzeResult, CancelPayload, EngineLogEntry, EngineStatusPayload, EvaluationEventPayload,
  ExportSgfPayload, LiveOptionsView, LoadSgfPayload, NavigatePayload, PlayPayload, RequestAnalysisPayload,
  RequestAnalysisResult, ReviewPayload, SetAutoAnalyzePayload, SetInfoPayload, SetInfoResult,
  SetLiveOptionsPayload, SetNamePayload, DeleteNodePayload, SnapshotPayload, BoardSyncPayload, SyncPayload, LibraryOpenPayload, LibraryOpenResult, SnapshotStamp,
  ReviewReportPayload, CancelReviewReportPayload, ReviewReportResult,
  CommentaryExplainMovePayload, CommentaryExplainResultPayload, CommentaryExplainGamePayload, CommentaryExplainGameResultPayload,
  CommentaryFollowUpPayload, CommentaryFollowUpResultPayload, CommentaryApplyPvPayload, CommentaryLlmConfigPayload, CommentaryLlmConfigResult,
} from './protocol';

/** 宿主实时分析控制器的结构（LiveAnalysisController 实现它；单测可传假实现） */
export interface RpcLiveController {
  requestAnalysis(req: { nodeId: string; reason: 'navigate' | 'research-move' | 'manual' | 'settings'; mode: Mode }): void;
  cancelAnalysis(): void;
  /** 是否存在在途的实时分析；用于 cancelAll 报告是否真的取消了任务 */
  hasActiveAnalysis?(): boolean;
  cancelAutomatic?(): void;
  setOptions?(opts: Partial<LiveOptionsView>): void;
}

export const DEFAULT_LIVE_VIEW: LiveOptionsView = {
  maxVisits: 300, topN: 8, includeOwnership: true, partialEverySec: 0.5, debounceMs: 120,
};

export interface GoRpcHostOptions {
  game: Game;
  engine: KataGoEngine;
  coach: GoCoachTools;
  /** 实时分析控制器；不传时 requestAnalysis 会明确报不可用 */
  live?: RpcLiveController;
  liveOptions?: Partial<LiveOptionsView>;
  /** 自动分析默认开；关闭后翻谱/落子的自动请求会被宿主拦截 */
  autoAnalyze?: boolean;
  /** 只读模型/后端标签（来自插件配置） */
  modelLabel?: string;
  backendLabel?: string;
  /** 事件缓冲区大小（断线重连回放用） */
  maxEvents?: number;
  navigationLimits?: { receipts: number; pending: number };
  /** 已处理 requestId 的记忆上限（重复请求会被拒绝） */
  maxSeenRequests?: number;
  /** 棋谱库；不传时 library* 方法明确报不可用 */
  library?: GameLibrary;
  /** 一键部署门面；不传时 deploy* 方法明确报不可用 */
  deploy?: DeployService;
  /** Commentary 服务；不传时 commentary* 方法明确报不可用 */
  commentary?: CommentaryService;
}

interface Waiter {
  afterSeq: number;
  resolve: (event: GoRpcEvent | null) => void;
  timer: NodeJS.Timeout;
}

function syncCanonicalEngineRules(game: Game): boolean {
  const info = game.info;
  let canonical: string;
  try {
    canonical = normalizeRules(info.rules);
  } catch {
    const resolved = resolveGameRules({
      rawRules: info.ruleResolution?.rawRules ?? info.rules,
      komi: info.komi,
      hasExplicitKomi: info.ruleResolution?.hasExplicitKomi ?? true,
      handicap: info.handicap,
    });
    canonical = resolved.engineRules;
  }
  if (canonical === info.rules) return false;
  // 传回现有 ruleResolution，保留 displayRule（如 korean）与 rawRules（如 Korean）供 UI 展示与 SGF 往返导出
  game.setInfo({
    rules: canonical,
    ...(info.ruleResolution ? { ruleResolution: info.ruleResolution } : {}),
  });
  return true;
}

function isObj(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const MAX_LOGS = 20;

export class GoRpcHost implements RpcPollHostLike {
  private readonly game: Game;
  private readonly engine: KataGoEngine;
  private readonly coach: GoCoachTools;
  private readonly live?: RpcLiveController;
  private readonly maxEvents: number;
  private readonly maxSeenRequests: number;
  private autoAnalyze: boolean;
  private autoVersion = 0;
  private liveOptions: LiveOptionsView;
  private readonly modelLabel?: string;
  private readonly backendLabel?: string;
  private readonly library?: GameLibrary;
  private readonly deploy?: DeployService;
  private readonly commentary?: CommentaryService;
  private readonly bootId = randomUUID();
  get streamBoot(): string { return this.bootId; }
  private explanationGeneration = 0;
  private docEpoch = 0;
  private replacing = false;
  // Only suppress synchronous intermediate states, never the async library read.
  private stagingSnapshot = false;
  private savedRev: number;
  private seq = 0;
  private events: GoRpcEvent[] = [];
  private readonly listeners = new Set<(event: GoRpcEvent) => void>();
  private readonly waiters = new Set<Waiter>();
  private readonly seen = new Set<string>();
  private readonly seenOrder: string[] = [];
  private readonly controllers = new Map<string, AbortController>();
  private readonly unsubscribeGame: () => void;
  private readonly logs: EngineLogEntry[] = [];
  private lastError: string | undefined;
  private engineVersion = '';
  private readonly onState: (state: EngineState, previous: EngineState) => void;
  private readonly onLog: (level: 'info' | 'warn' | 'error', message: string) => void;
  private readonly reviewReportService: ReviewReportService;

  constructor(options: GoRpcHostOptions) {
    this.game = options.game;
    this.savedRev = this.game.version;
    this.engine = options.engine;
    this.coach = options.coach;
    this.live = options.live;
    this.liveOptions = { ...DEFAULT_LIVE_VIEW, ...(options.liveOptions ?? {}) };
    this.autoAnalyze = options.autoAnalyze ?? true;
    this.modelLabel = options.modelLabel;
    this.backendLabel = options.backendLabel;
    this.library = options.library;
    this.deploy = options.deploy;
    this.commentary = options.commentary;
    this.commentary?.setDocEpochProvider(() => this.docEpoch);
    this.maxEvents = options.maxEvents ?? 500;
    const limits = options.navigationLimits ?? { receipts: 8192, pending: 128 };
    if (![limits.receipts, limits.pending].every(n => Number.isSafeInteger(n) && n > 0)) throw Error('Navigation limits');
    this.navigationLimits = Object.freeze({ ...limits });
    this.maxSeenRequests = options.maxSeenRequests ?? 2000;
    this.reviewReportService = new ReviewReportService({
      game: this.game,
      engine: this.engine,
      configHash: this.modelLabel ?? 'default',
      getStamp: () => this.stamp(),
    });

    this.onState = (state, previous) => {
      this.pushLog(state === 'failed' ? 'error' : 'info', `引擎状态 ${previous} → ${state}`);
      this.emit('engineStatus', this.statusView());
    };
    this.onLog = (level, message) => {
      this.pushLog(level, message);
      if (level === 'error') this.lastError = message;
      this.emit('engineStatus', this.statusView());
    };
    this.engine.on('state', this.onState);
    this.engine.on('log', this.onLog);
    this.unsubscribeGame = this.game.subscribe(() => {
      if (!this.stagingSnapshot) this.emit('snapshot', this.snapshotPayload());
    });
  }

  subscribe(listener: (event: GoRpcEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  async waitForEvent(afterSeq: number, timeoutMs: number): Promise<GoRpcEvent | null> {
    const existing = this.events.find((event) => event.seq > afterSeq);
    if (existing) return existing;
    return new Promise<GoRpcEvent | null>((resolve) => {
      const waiter: Waiter = {
        afterSeq,
        resolve,
        timer: setTimeout(() => { this.waiters.delete(waiter); resolve(null); }, timeoutMs),
      };
      this.waiters.add(waiter);
    });
  }

  async handle(request: GoRpcRequest): Promise<GoRpcResponse> {
    if (!request || typeof request.requestId !== 'string' || request.requestId.length === 0) {
      return fail('', 'BAD_REQUEST', 'requestId 必须是非空字符串');
    }
    if (typeof request.type !== 'string' || request.type.length === 0) {
      return fail(request.requestId, 'BAD_REQUEST', 'type 必须是非空字符串');
    }
    if (request.type === 'navigate' && request.requestId.startsWith('@nav/'))
      return fail(request.requestId, 'SPACE_CLOSED', '需要可靠导航通道');
    if (this.seen.has(request.requestId)) {
      return fail(request.requestId, 'DUPLICATE_REQUEST', `requestId ${request.requestId} 已被使用，必须唯一`);
    }
    this.remember(request.requestId);

    const payload = request.payload;
    try {
      switch (request.type) {
        case 'snapshot': return ok(request.requestId, { ...this.snapshotPayload(), ...(this.replacing ? { replacing: true } : {}) });
        case 'sync': {
          const sync = await this.syncPayload(isObj(payload) && payload.boardOnly === true);
          return ok(request.requestId, isObj(payload) && payload.eventTree === 1 ? { ...sync, eventTree: 1 } : sync);
        }
        case 'navigate': return this.navigate(request.requestId, payload as unknown as NavigatePayload);
        case 'play': return this.play(request.requestId, payload as unknown as PlayPayload);
        case 'loadSgf': return this.loadSgf(request.requestId, payload as unknown as LoadSgfPayload);
        case 'setName': return this.setName(request.requestId, payload as unknown as SetNamePayload);
        case 'deleteNode': return this.deleteNode(request.requestId, payload as unknown as DeleteNodePayload);
        case 'promoteVariation': return this.promoteVariation(request.requestId, payload as unknown as { nodeId: string });
        case 'exportSgf': return ok(request.requestId, { sgf: this.game.toSgf() } satisfies ExportSgfPayload);
        case 'analyze': return await this.analyze(request.requestId, payload as unknown as AnalyzePayload);
        case 'cancel': return this.cancel(payload as unknown as CancelPayload);
        case 'cancelAll': return this.cancelAll(request.requestId);
        case 'review': return await this.review(request.requestId, payload as unknown as ReviewPayload);
        case 'reviewReport': return await this.handleReviewReport(request.requestId, payload as unknown as ReviewReportPayload);
        case 'cancelReviewReport': return this.handleCancelReviewReport(request.requestId, payload as unknown as CancelReviewReportPayload);
        case 'engineStatus': return ok(request.requestId, await this.statusFresh());
        case 'engineStart': return await this.engineAction(request.requestId, 'start');
        case 'engineStop': return await this.engineAction(request.requestId, 'stop');
        case 'engineRestart': return await this.engineAction(request.requestId, 'restart');
        case 'setInfo': return this.setInfo(request.requestId, payload as unknown as SetInfoPayload);
        case 'requestAnalysis': return this.requestAnalysis(request.requestId, payload as unknown as RequestAnalysisPayload);
        case 'cancelAnalysis': return this.cancelAnalysis(request.requestId);
        case 'setAutoAnalyze': return this.setAutoAnalyze(request.requestId, payload as unknown as SetAutoAnalyzePayload);
        case 'setLiveOptions': return this.setLiveOptions(request.requestId, payload as unknown as SetLiveOptionsPayload);
        case 'libraryList': return await this.libraryList(request.requestId);
        case 'librarySave': return await this.librarySave(request.requestId, payload as unknown as { name?: string; sgf: string; source?: 'study' | 'review' | 'import'; cursorNodeId?: string; cursorPath?: Array<{ color: 'B' | 'W'; point: { x: number; y: number } | null }>; cursorMoveNumber?: number });
        case 'libraryLoad': return await this.libraryLoad(request.requestId, payload as unknown as { id: string });
        case 'libraryDelete': return await this.libraryDelete(request.requestId, payload as unknown as { id: string });
        case 'libraryRename': return await this.libraryRename(request.requestId, payload as unknown as { id: string; name: string });
        case 'libraryOpen': return await this.libraryOpen(request.requestId, payload as unknown as LibraryOpenPayload);
        case 'libraryImportUrl': return await this.libraryImportUrl(request.requestId, payload as unknown as { url: string; name?: string; importId?: string });
        case 'libraryImportCancel': return this.libraryImportCancel(request.requestId, payload as unknown as { importId: string });
        case 'deployStatus': return await this.deployStatus(request.requestId);
        case 'deployInstall': return await this.deployInstall(request.requestId);
        case 'tsumegoPackList': return await this.tsumegoPackList(request.requestId);
        case 'tsumegoPackInstall': return await this.tsumegoPackInstall(request.requestId, payload as unknown as { manifestJson?: string; pack?: TsumegoPackManifest; allowUnverified?: boolean });
        case 'tsumegoPackLoad': return await this.tsumegoPackLoad(request.requestId, payload as unknown as { id: string });
        case 'commentaryExplainMove': {
          if (!this.commentary) return fail(request.requestId, 'COMMENTARY_UNAVAILABLE', 'CommentaryService 未启用');
          return ok(request.requestId, await this.commentary.explainMove(payload as unknown as CommentaryExplainMovePayload) satisfies CommentaryExplainResultPayload);
        }
        case 'commentaryExplainGame': {
          if (!this.commentary) return fail(request.requestId, 'COMMENTARY_UNAVAILABLE', 'CommentaryService 未启用');
          const data = payload as { bootId?: string; targetNodeId?: string; analysisKey?: string };
          const matches = () => {
            if (data?.bootId !== undefined && data.bootId !== this.bootId) return false;
            if (data?.analysisKey === undefined) return true;
            const target = data.targetNodeId && this.game.getNode(data.targetNodeId);
            return !!target && data.analysisKey === JSON.stringify([this.game.analysisRevision,
              this.game.lineThrough(target).map(n => [n.id, this.game.evalCache.has(n.id) ? this.game.evalCache.revisionOf(n.id) : 0])]);
          };
          if (!matches()) return fail(request.requestId, 'STALE_DOCUMENT', '评估已变化，请刷新报告');
          const result = await this.commentary.explainGame(payload as unknown as CommentaryExplainGamePayload);
          if (!matches()) return fail(request.requestId, 'STALE_DOCUMENT', '讲解依据已更新');
          return ok(request.requestId, result satisfies CommentaryExplainGameResultPayload);
        }
        case 'commentaryFollowUp': {
          if (!this.commentary) return fail(request.requestId, 'COMMENTARY_UNAVAILABLE', 'CommentaryService 未启用');
          return ok(request.requestId, await this.commentary.followUp(payload as unknown as CommentaryFollowUpPayload) satisfies CommentaryFollowUpResultPayload);
        }
        case 'commentaryApplyPv': {
          if (!this.commentary) return fail(request.requestId, 'COMMENTARY_UNAVAILABLE', 'CommentaryService 未启用');
          return ok(request.requestId, await this.commentary.applyPv(payload as unknown as CommentaryApplyPvPayload));
        }
        case 'commentaryLlmConfig': {
          if (!this.commentary) return fail(request.requestId, 'COMMENTARY_UNAVAILABLE', 'CommentaryService 未启用');
          const p = payload as unknown as CommentaryLlmConfigPayload;
          if (p.action === 'get') return ok(request.requestId, { action: 'get', config: this.commentary.getLlmConfig() } satisfies CommentaryLlmConfigResult);
          if (p.action === 'set') {
            const config = this.commentary.saveLlmConfig(p);
            this.explanationGeneration++;
            this.emit('engineStatus', this.statusView());
            return ok(request.requestId, { action: 'set', config } satisfies CommentaryLlmConfigResult);
          }
          if (p.action === 'test') return ok(request.requestId, { action: 'test', result: await this.commentary.testLlm() } satisfies CommentaryLlmConfigResult);
          return fail(request.requestId, 'BAD_REQUEST', 'action 必须是 get/set/test');
        }
        default: return fail(request.requestId, 'BAD_REQUEST', `未知 RPC type: ${request.type}`);
      }
    } catch (error) {
      return fail(request.requestId, 'INTERNAL', error instanceof Error ? error.message : String(error));
    }
  }

  close(): void {
    this.unsubscribeGame();
    this.engine.off('state', this.onState);
    this.engine.off('log', this.onLog);
    this.reviewReportService.cancel();
    for (const controller of this.controllers.values()) controller.abort();
    this.controllers.clear();
    for (const waiter of this.waiters) { clearTimeout(waiter.timer); waiter.resolve(null); }
    this.waiters.clear();
    this.listeners.clear();
  }

  // ── 内部 ──────────────────────────────────────────────────────────────

  private remember(requestId: string): void {
    this.seen.add(requestId);
    this.seenOrder.push(requestId);
    if (this.seenOrder.length > this.maxSeenRequests) {
      const old = this.seenOrder.shift()!;
      this.seen.delete(old);
    }
  }

  private pushLog(level: 'info' | 'warn' | 'error', text: string): void {
    this.logs.push({ ts: Date.now(), level, text });
    if (this.logs.length > MAX_LOGS) this.logs.splice(0, this.logs.length - MAX_LOGS);
  }

  private stamp(): SnapshotStamp { return { bootId: this.bootId, docEpoch: this.docEpoch, rev: this.game.version, treeRev: this.game.treeRevision }; }

  private snapshotPayload(): SnapshotPayload {
    return { snapshot: this.game.getSnapshot(), analysisRevision: this.game.analysisRevision, stamp: this.stamp() };
  }

  /** 整局替换/显式取消的统一入口；返回实际取消的任务计数。 */
  private cancelAllInFlight(): { count: number; liveCancelled: boolean; reviewCancelled: boolean } {
    const liveCancelled = this.live?.hasActiveAnalysis?.() === true;
    this.live?.cancelAnalysis();
    const reviewCancelled = this.reviewReportService.cancel();
    let count = 0;
    const controllers = [...this.controllers.values()];
    for (const controller of controllers) {
      if (!controller.signal.aborted) {
        controller.abort();
        count++;
      }
    }
    this.controllers.clear();
    return { count, liveCancelled, reviewCancelled };
  }

  private replaceGameLocked(sgf: string, mode: 'strict' | 'lenient' = 'lenient', cursorPath?: LoadSgfPayload['cursorPath']): SnapshotPayload {
    // 旧局有未保存变更时，先写单槽 autosave；失败不阻塞换局。
    const old = this.game.getSnapshot();
    const hasMoves = old.line.some((entry) => !!entry.move) || old.variations.some((v) => !!v.move);
    if (this.library && this.game.version > this.savedRev && hasMoves) {
      try { this.library.autosave(this.game.toSgf()); this.pushLog('info', '换局前已写 autosave/last-replaced.sgf'); }
      catch (e) { this.pushLog('warn', `autosave 失败：${e instanceof Error ? e.message : String(e)}`); }
    }
    this.cancelAllInFlight();
    this.stagingSnapshot = true;
    try {
      // loadSgf validates before mutating and initializes the cursor at the root.
      this.game.loadSgf(sgf, { mode });
      this.docEpoch++;
      syncCanonicalEngineRules(this.game);
      if (Array.isArray(cursorPath) && cursorPath.length) {
        let node = this.game.getNode(this.game.getSnapshot().path[0] ?? '');
        for (const step of cursorPath) {
          const child = node?.children.find((c) => c.move && c.move.color === step.color &&
            (c.move.point === null ? step.point === null : !!step.point && c.move.point.x === step.point.x && c.move.point.y === step.point.y));
          if (!child) break;
          node = child;
        }
        if (node) this.game.selectNode(node.id);
      }
      this.savedRev = this.game.version;
    } finally {
      this.stagingSnapshot = false;
    }
    const final = this.snapshotPayload();
    this.emit('snapshot', final);
    return final;
  }

  private async syncPayload(boardOnly: boolean): Promise<SyncPayload | BoardSyncPayload> {
    const engine = await this.statusFresh();
    // Read state and event cursor together after the last asynchronous operation.
    const base = { ...this.snapshotPayload(), seq: this.seq, sourceInfo: this.game.sourceInfo, engine };
    if (boardOnly) return base;
    const evaluations = [...this.game.evalCache.entries()].map(([nodeId, evaluation]) => ({
      nodeId, evaluation, analysisRevision: this.game.analysisRevision,
    }));
    return { ...base, evaluations, sgf: this.game.toSgf() };
  }

  /** 同步视图：只用缓存信息，不调用引擎（事件推送里用） */
  private statusView(): EngineStatusPayload {
    return {
      state: this.engine.state,
      ...(this.engine.pid !== undefined ? { pid: this.engine.pid } : {}),
      ...(this.lastError !== undefined ? { error: this.lastError } : {}),
      queue: this.engine.queue,
      ...(this.modelLabel ? { model: this.modelLabel } : {}),
      ...(this.backendLabel ? { backend: this.backendLabel } : {}),
      ...(this.engineVersion ? { version: this.engineVersion } : {}),
      recentLogs: [...this.logs],
      autoAnalyze: this.autoAnalyze, autoVersion: this.autoVersion,
      explanationGeneration: this.explanationGeneration,
      live: { ...this.liveOptions },
    };
  }

  /** 新鲜视图：ready 时顺便查一次真实版本；失败不伪造 */
  private async statusFresh(): Promise<EngineStatusPayload> {
    if (this.engine.state === 'ready' && this.engineVersion === '') {
      try {
        const health = await this.engine.health(2000);
        this.engineVersion = health.version;
      } catch { /* 版本查询失败时保持未知 */ }
    }
    return this.statusView();
  }

  private async engineAction(requestId: string, action: 'start' | 'stop' | 'restart'): Promise<GoRpcResponse> {
    const state = this.engine.state;
    if (action === 'start' && (state === 'starting' || state === 'stopping' || state === 'restarting' || state === 'ready')) {
      return fail(requestId, 'ENGINE_BUSY', `引擎当前是 ${state}，不能重复启动`);
    }
    if (action === 'stop' && (state === 'stopping' || state === 'stopped')) {
      return fail(requestId, 'ENGINE_BUSY', `引擎当前是 ${state}，不能重复停止`);
    }
    try {
      if (action === 'start') await this.engine.start();
      else if (action === 'stop') await this.engine.stop();
      else await this.engine.restart();
      if (action !== 'stop') this.lastError = undefined;
      return ok(requestId, await this.statusFresh());
    } catch (error) {
      return fail(requestId, 'ENGINE_ERROR', error instanceof Error ? error.message : String(error));
    }
  }

  private readonly navigationLimits: { receipts: number; pending: number };
  private readonly navigationFlights = new Map<string, { binding: string; promise: Promise<GoRpcResponse> }>();

  private windows?: NavigationWindows;
  #navigationKey?: crypto.KeyObject;
  // Opt in once at trusted host initialization. No remotely allocated owners.
  configureNavigationWindows(owners: string[], pages: number, width: number) {
    if (this.windows || this.navigationFlights.size || this.game.navigationUsage.receipts)
      throw Error('Navigation already active');
    const windows = new NavigationWindows(this.game, this.bootId, owners, pages, width, this.navigationLimits);
    this.windows = windows;
    return {
      open: (owner: string) => windows.open(owner),
      // Only trusted page bootstrap can allocate this distinct command namespace.
      openEval: (owner: string) => {
        this.#navigationKey ??= crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey;
        const publicKey = crypto.createPublicKey(this.#navigationKey).export({ format: 'jwk' });
        return { prefix: windows.open(owner, true), publicKey };
      },
      seal: (owner: string, name: string) => windows.seal(owner, name),
      inventory: (owner: string) => windows.inventory(owner),
      canRecover: () => !this.replacing && this.navigationFlights.size === 0,
      canAbandon: (owner: string, name: string) => windows.canAbandon(owner, name),
      abandon: (owner: string, name: string) => !this.replacing && this.navigationFlights.size === 0
        ? windows.abandon(owner, name) : undefined,
    };
  }

  // Trusted in-process entry point. Never obtain the subject from the JSON body.
  navigationCommand(subject: string, request: GoRpcRequest): Promise<GoRpcResponse> {
    const id = request.requestId;
    const reject = (code: string) => Promise.resolve(fail(id, code, code));
    const read = request.type === 'navigationReceipt';
    const p = request.payload;
    if (request.type === 'navigationAck') {
      if (!isObj(p) || p.bootId !== this.bootId) return reject('STALE_DOCUMENT');
      if (!this.windows || typeof p.requestId !== 'string') return reject('BAD_ACK');
      const address = this.windows.locate(subject, p.requestId);
      if (typeof address === 'string') return reject(address);
      return this.windows.confirm(address, p) ? Promise.resolve(ok(id, { confirmed: p.requestId })) : reject('BAD_ACK');
    }
    if (!isObj(p) || (!read && request.type !== 'navigate')) return reject('BAD_REQUEST');
    const commandId = read ? p.commandId : id;
    const { nodeId, bootId, docEpoch, expectedRev, expectedTreeRev, knownTreeRev } = p;
    const valid = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
    const text = (x: unknown): x is string => typeof x === 'string' && !!x && x.length <= 256;
    if (!text(subject) || !text(commandId) || !text(nodeId) || !text(bootId) || !valid(docEpoch) ||
        [expectedRev, expectedTreeRev, knownTreeRev].some(x => x !== undefined && !valid(x))) return reject('BAD_REQUEST');
    if (bootId !== this.bootId) return reject(read ? 'OUTCOME_UNKNOWN' : 'STALE_DOCUMENT');
    const windows = this.windows;
    if (!windows && commandId.startsWith('@nav/')) return reject('SPACE_CLOSED');
    const address = windows?.locate(subject, commandId);
    if (typeof address === 'string') return reject(address);
    const extended = commandId.startsWith('@nav/e1/');
    const fromNode = p.fromNode;
    if (extended ? (!address || !this.#navigationKey || p.evalFence !== 1 || !text(fromNode) ||
        !valid(expectedRev) || !valid(expectedTreeRev) || knownTreeRev !== expectedTreeRev)
      : p.evalFence !== undefined) return reject('BAD_REQUEST');
    const key = JSON.stringify([bootId, subject, commandId]);
    const encoded = JSON.stringify([...(extended ? ['navigate/3', commandId, fromNode] : address ? ['navigate/2', commandId] : ['navigate/1']), bootId, docEpoch,
      expectedTreeRev ?? null, expectedRev ?? null, nodeId]);
    // Node 20.12+ provides one-shot SHA-256. Keep older Node 20 supported.
    const binding = typeof crypto.hash === 'function' ? crypto.hash('sha256', encoded, 'hex')
      : createHash('sha256').update(encoded).digest('hex');
    const existing = address?.slot.entries.get(address.seq);
    if (existing && existing.binding !== binding) return reject('COMMAND_CONFLICT');
    if (existing?.rejected) return reject(existing.rejected);
    const receipt = this.game.navigationReceipt(key);
    if (receipt) {
      if (receipt.binding !== binding) return reject('COMMAND_CONFLICT');
      // A historical receipt can never supply a snapshot to be adopted again.
      return Promise.resolve(read ? ok(id, receipt) : { ...ok(id, { replay: true }), navigationReceipt: receipt });
    }
    const flight = this.navigationFlights.get(key);
    if (flight) {
      if (flight.binding !== binding) return reject('COMMAND_CONFLICT');
      return read ? reject('IN_PROGRESS') : flight.promise;
    }
    if (read) return reject('OUTCOME_UNKNOWN');
    if (this.navigationFlights.size >= 64) return reject('NAVIGATION_BUSY');
    if (windows && address) {
      const refused = windows.admit(address, key, binding,
        valid(expectedRev) ? expectedRev : undefined, valid(expectedTreeRev) ? expectedTreeRev : undefined);
      if (refused) return reject(refused);
    }
    const execute = (): GoRpcResponse => {
      if (windows && address && !windows.canPublish(address))
        return fail(id, address.slot.sealed ? 'SPACE_CLOSED' : 'NAVIGATION_BUSY', '导航未提交');
      // Recheck the original conditions after admission, immediately before commit.
      const before = this.game.version;
      const fence = this.game.navigationFence;
      const stale = extended
        ? !valid(expectedRev) || expectedRev < fence || expectedRev > before || fromNode !== this.game.current.id
        : expectedRev !== undefined && expectedRev !== before;
      if (this.replacing || docEpoch !== this.docEpoch ||
          (expectedTreeRev !== undefined && expectedTreeRev !== this.game.treeRevision) ||
          stale) return fail(id, 'STALE_DOCUMENT', '棋局已更新');
      if (!this.game.getNode(nodeId)) return fail(id, 'NOT_FOUND', '节点不存在');
      // Synchronous prepare. A proof becomes visible only through the committed Game record.
      const after = before + Number(nodeId !== fromNode);
      const witness = extended ? { fence, before, proof: crypto.sign('sha256',
        Buffer.from(JSON.stringify(['nav-proof/1', binding, fence, before, after])),
        { key: this.#navigationKey!, dsaEncoding: 'ieee-p1363' }).toString('base64') } : undefined;
      const committed = this.game.commitNavigation(key, { ...witness, requestId: commandId, binding,
        nodeId, bootId, docEpoch }, this.navigationLimits);
      if (!committed) return fail(id, 'NAVIGATION_BUSY', '导航记录容量已满');
      // A reentrant listener may already have moved on. Never label its view as this result.
      if (this.game.version !== committed.rev || this.docEpoch !== committed.docEpoch)
        return { ...ok(id, { superseded: true }), navigationReceipt: committed };
      const result = this.snapshotPayload();
      if (knownTreeRev === committed.treeRev) {
        const { tree, ...snapshotWithoutTree } = result.snapshot;
        return { ...ok(id, { stamp: result.stamp, analysisRevision: result.analysisRevision, snapshotWithoutTree }),
          navigationReceipt: committed };
      }
      return { ...ok(id, result), navigationReceipt: committed };
    };
    const promise = Promise.resolve().then(() => {
      let result: GoRpcResponse | undefined;
      try { return result = execute(); }
      finally {
        if (windows && address && !result?.ok) windows.finish(address, result?.error?.code ?? 'INTERNAL_ERROR');
        this.navigationFlights.delete(key);
      }
    });
    this.navigationFlights.set(key, { binding, promise });
    return promise;
  }

  private navigate(requestId: string, payload: NavigatePayload): GoRpcResponse {
    if (!payload || typeof payload.nodeId !== 'string') return fail(requestId, 'BAD_REQUEST', 'nodeId 必填');
    // Legacy navigation stays full even if it supplies a numeric tree hint.
    if (payload.knownTreeRev !== undefined &&
        (!Number.isSafeInteger(payload.knownTreeRev) || payload.knownTreeRev < 0)) {
      return fail(requestId, 'BAD_REQUEST', '树版本无效');
    }
    if ((payload.bootId !== undefined || payload.docEpoch !== undefined) &&
        (payload.bootId !== this.bootId || payload.docEpoch !== this.docEpoch)) {
      return fail(requestId, 'STALE_DOCUMENT', '棋局已切换，请重新选择节点');
    }
    if (!this.game.getNode(payload.nodeId)) return fail(requestId, 'NOT_FOUND', `节点 ${payload.nodeId} 不存在`);
    this.game.selectNode(payload.nodeId);
    const result = this.snapshotPayload();
    if (payload.bootId === this.bootId && payload.docEpoch === this.docEpoch &&
        payload.knownTreeRev === this.game.treeRevision) {
      const { tree, ...snapshotWithoutTree } = result.snapshot;
      return ok(requestId, { stamp: result.stamp, analysisRevision: result.analysisRevision, snapshotWithoutTree });
    }
    return ok(requestId, result);
  }

  private play(requestId: string, payload: PlayPayload): GoRpcResponse {
    if (!payload || !('point' in payload)) return fail(requestId, 'BAD_REQUEST', 'point 必填（pass 用 null）');
    const point = payload.point;
    if (point !== null && (!isObj(point) || typeof point.x !== 'number' || typeof point.y !== 'number')) {
      return fail(requestId, 'BAD_REQUEST', 'point 必须是 {x,y} 或 null');
    }
    const result = this.game.play(point, payload.color);
    if (!result.ok) return fail(requestId, 'INVALID_MOVE', `落子非法: ${result.reason}`, { reason: result.reason });
    return ok(requestId, { ...this.snapshotPayload(), created: result.created, nodeId: result.node.id });
  }

  private loadSgf(requestId: string, payload: LoadSgfPayload): GoRpcResponse {
    if (!payload || typeof payload.sgf !== 'string') return fail(requestId, 'BAD_REQUEST', 'sgf 必填');
    try {
      if (this.replacing) return fail(requestId, 'LIBRARY_BUSY', '已有整局替换正在进行');
      this.replacing = true;
      try {
        return ok(requestId, this.replaceGameLocked(payload.sgf, payload.mode, payload.cursorPath));
      } finally { this.replacing = false; }
    } catch (error) {
      return fail(requestId, 'INVALID_SGF', error instanceof Error ? error.message : String(error));
    }
  }

  private setName(requestId: string, payload: SetNamePayload): GoRpcResponse {
    if (!payload || typeof payload.nodeId !== 'string') return fail(requestId, 'BAD_REQUEST', 'nodeId 必填');
    if (!this.game.getNode(payload.nodeId)) return fail(requestId, 'NOT_FOUND', `节点 ${payload.nodeId} 不存在`);
    this.game.setName(payload.nodeId, typeof payload.name === 'string' ? payload.name : '');
    return ok(requestId, this.snapshotPayload());
  }

  private deleteNode(requestId: string, payload: DeleteNodePayload): GoRpcResponse {
    if (!payload || typeof payload.nodeId !== 'string') return fail(requestId, 'BAD_REQUEST', 'nodeId 必填');
    if (!this.game.getNode(payload.nodeId)) return fail(requestId, 'NOT_FOUND', `节点 ${payload.nodeId} 不存在`);
    if (!this.game.deleteNode(payload.nodeId)) return fail(requestId, 'MAINLINE', '不能删除当前主线上的节点');
    return ok(requestId, this.snapshotPayload());
  }

  private async analyze(requestId: string, payload: AnalyzePayload): Promise<GoRpcResponse> {
    const nodeId = typeof payload?.nodeId === 'string' ? payload.nodeId : this.game.current.id;
    const node = this.game.getNode(nodeId);
    if (!node) return fail(requestId, 'NOT_FOUND', `节点 ${nodeId} 不存在`);

    const revision = this.game.analysisRevision;
    const docEpoch = this.docEpoch;
    const controller = new AbortController();
    this.controllers.set(requestId, controller);
    try {
      const spec = this.game.exportPosition(node); // 不可信棋谱会抛错，由外层转成 INTERNAL
      const evaluation = await this.engine.analyze(spec, {
        maxVisits: typeof payload?.maxVisits === 'number' ? payload.maxVisits : undefined,
        includeOwnership: payload?.includeOwnership === true,
        topN: typeof payload?.topN === 'number' ? payload.topN : undefined,
        analysisPVLen: typeof payload?.pvLength === 'number' ? payload.pvLength : undefined,
        signal: controller.signal,
      });
      const stillValid = revision === this.game.analysisRevision && this.game.getNode(nodeId) !== undefined;
      if (stillValid) {
        this.game.evalCache.setIf(nodeId, evaluation, () => revision === this.game.analysisRevision && this.game.getNode(nodeId) !== undefined);
      }
      const eventPayload: EvaluationEventPayload = { nodeId, analysisRevision: revision, docEpoch, evaluation, persisted: stillValid };
      this.emit('evaluation', eventPayload);
      const result: AnalyzeResult = { nodeId, analysisRevision: revision, evaluation };
      return ok(requestId, result);
    } catch (error) {
      if (isCancelled(error)) return fail(requestId, 'CANCELLED', '分析已取消');
      return fail(requestId, 'ENGINE_ERROR', error instanceof Error ? error.message : String(error));
    } finally {
      this.controllers.delete(requestId);
    }
  }

  private cancel(payload: CancelPayload): GoRpcResponse {
    if (!payload || typeof payload.targetRequestId !== 'string') return fail('', 'BAD_REQUEST', 'targetRequestId 必填');
    const controller = this.controllers.get(payload.targetRequestId);
    if (!controller) return ok(payload.targetRequestId, { cancelled: false });
    controller.abort();
    this.emit('cancelled', { targetRequestId: payload.targetRequestId });
    return ok(payload.targetRequestId, { cancelled: true });
  }

  private cancelAll(requestId: string): GoRpcResponse {
    const result = this.cancelAllInFlight();
    return ok(requestId, { cancelled: result.count > 0 || result.liveCancelled || result.reviewCancelled, count: result.count });
  }

  private promoteVariation(requestId: string, payload: { nodeId: string }): GoRpcResponse {
    if (!payload || typeof payload.nodeId !== 'string') return fail(requestId, 'BAD_REQUEST', 'nodeId 必填');
    if (!this.game.promoteVariation(payload.nodeId)) return fail(requestId, 'MAINLINE', '该分支不存在或已经是主线');
    return ok(requestId, this.snapshotPayload());
  }

  private setInfo(requestId: string, payload: SetInfoPayload): GoRpcResponse {
    if (!payload || typeof payload !== 'object') return fail(requestId, 'BAD_REQUEST', '设置内容必填');
    const patch: Partial<Omit<GameInfo, 'size'>> = {};
    if (payload.komi !== undefined) {
      const komi = payload.komi;
      if (typeof komi !== 'number' || !Number.isFinite(komi) || komi < -100 || komi > 100) {
        return fail(requestId, 'INVALID_KOMI', '贴目必须是 -100 到 100 之间的有限数字');
      }
      patch.komi = komi;
    }
    if (payload.rules !== undefined) {
      if (typeof payload.rules !== 'string' || payload.rules.trim() === '') {
        return fail(requestId, 'BAD_REQUEST', '规则名必须是非空字符串');
      }
      try {
        patch.rules = normalizeRules(payload.rules);
      } catch (error) {
        return fail(requestId, 'RULES_UNSUPPORTED', error instanceof Error ? error.message : String(error));
      }
    }
    for (const field of ['playerBlack', 'playerWhite', 'result', 'name', 'date', 'event'] as const) {
      const value = payload[field];
      if (value === undefined) continue;
      if (typeof value !== 'string' || value.length > 200) return fail(requestId, 'BAD_REQUEST', `${field} 必须是不超过 200 字的字符串`);
      patch[field] = value;
    }
    if (Object.keys(patch).length === 0) {
      return fail(requestId, 'BAD_REQUEST', '没有要应用的棋局设置');
    }
    if (payload.manualKomi !== undefined || this.game.info.ruleResolution) {
      const prevRes = this.game.info.ruleResolution;
      const nextRules = patch.rules ?? this.game.info.rules;
      const lower = nextRules.trim().toLowerCase();
      const displayRule = patch.rules !== undefined
        ? (lower === 'japanese' ? 'japanese' : lower === 'tromp-taylor' ? 'tromp-taylor' : 'chinese')
        : (prevRes?.displayRule ?? (lower === 'japanese' ? 'japanese' : lower === 'tromp-taylor' ? 'tromp-taylor' : 'chinese'));
      const nextKomi = patch.komi ?? this.game.info.komi;
      const nextHandicapKind = prevRes?.handicapKind === 'sen' && nextKomi !== 0
        ? 'none'
        : (prevRes?.handicapKind ?? (this.game.info.handicap >= 2 ? 'handicap' : 'none'));
      const nextResolution = {
        source: patch.rules !== undefined ? 'ru' as const : (prevRes?.source ?? 'ru' as const),
        displayRule,
        ...(patch.rules === undefined && prevRes?.rawRules ? { rawRules: prevRes.rawRules } : {}),
        hasExplicitKomi: prevRes?.hasExplicitKomi ?? true,
        handicapKind: nextHandicapKind,
        manualKomi: payload.manualKomi ?? prevRes?.manualKomi,
        ...(prevRes?.warnings ? { warnings: prevRes.warnings } : {}),
      };
      patch.ruleResolution = nextResolution;
    }
    this.live?.cancelAnalysis();
    this.game.setInfo(patch);
    const result: SetInfoResult = {
      ...this.snapshotPayload(), info: this.game.info, sourceInfo: this.game.sourceInfo,
    };
    return ok(requestId, result);
  }

  private requestAnalysis(requestId: string, payload: RequestAnalysisPayload): GoRpcResponse {
    const nodeId = typeof payload?.nodeId === 'string' ? payload.nodeId : this.game.current.id;
    if (!this.game.getNode(nodeId)) return fail(requestId, 'NOT_FOUND', `节点 ${nodeId} 不存在`);
    const reason = payload?.reason ?? 'manual';
    if (payload?.mode === 'kifu' && reason !== 'settings') {
      return ok(requestId, { queued: false, skipped: 'kifu-mode' } satisfies RequestAnalysisResult);
    }
    if (this.engine.state !== 'ready') {
      if (reason === 'navigate' || reason === 'research-move') {
        return ok(requestId, { queued: false, skipped: 'engine-not-ready' } satisfies RequestAnalysisResult);
      }
      return fail(requestId, 'ENGINE_NOT_READY', '请先启动引擎');
    }
    if (!this.autoAnalyze && (reason === 'navigate' || reason === 'research-move')) {
      return ok(requestId, { queued: false, skipped: 'auto-off' } satisfies RequestAnalysisResult);
    }
    if (!this.live) return fail(requestId, 'UNAVAILABLE', '实时分析控制器未启用');
    if (!this.game.getSnapshot().trusted) {
      return ok(requestId, { queued: false, skipped: 'untrusted' } satisfies RequestAnalysisResult);
    }
    this.live.requestAnalysis({ nodeId, reason, mode: (payload?.mode ?? 'review') as Mode });
    return ok(requestId, { queued: true } satisfies RequestAnalysisResult);
  }

  private cancelAnalysis(requestId: string): GoRpcResponse {
    this.live?.cancelAnalysis();
    return ok(requestId, { cancelled: true });
  }

  private setAutoAnalyze(requestId: string, payload: SetAutoAnalyzePayload): GoRpcResponse {
    if (typeof payload?.enabled !== 'boolean') return fail(requestId, 'BAD_REQUEST', 'enabled 必须是布尔值');
    this.autoAnalyze = payload.enabled;
    this.autoVersion++;
    if (!payload.enabled) this.live?.cancelAutomatic?.();
    this.emit('engineStatus', this.statusView());
    return ok(requestId, { enabled: this.autoAnalyze, autoVersion: this.autoVersion });
  }

  private setLiveOptions(requestId: string, payload: SetLiveOptionsPayload): GoRpcResponse {
    const next: Partial<LiveOptionsView> = {};
    if (payload?.maxVisits !== undefined) {
      if (!Number.isFinite(payload.maxVisits) || payload.maxVisits < 1) return fail(requestId, 'BAD_REQUEST', 'maxVisits 必须是正整数');
      next.maxVisits = Math.round(payload.maxVisits);
    }
    if (payload?.topN !== undefined) {
      if (!Number.isFinite(payload.topN) || payload.topN < 1) return fail(requestId, 'BAD_REQUEST', 'topN 必须是正整数');
      next.topN = Math.round(payload.topN);
    }
    if (payload?.includeOwnership !== undefined) next.includeOwnership = payload.includeOwnership === true;
    if (payload?.partialEverySec !== undefined) {
      if (!Number.isFinite(payload.partialEverySec) || payload.partialEverySec < 0) return fail(requestId, 'BAD_REQUEST', 'partialEverySec 必须 >= 0');
      next.partialEverySec = payload.partialEverySec;
    }
    if (payload?.debounceMs !== undefined) {
      if (!Number.isFinite(payload.debounceMs) || payload.debounceMs < 0) return fail(requestId, 'BAD_REQUEST', 'debounceMs 必须 >= 0');
      next.debounceMs = payload.debounceMs;
    }
    this.liveOptions = { ...this.liveOptions, ...next };
    this.live?.setOptions?.(this.liveOptions);
    this.emit('engineStatus', this.statusView());
    return ok(requestId, { ...this.liveOptions });
  }

  private async handleReviewReport(requestId: string, payload: ReviewReportPayload): Promise<GoRpcResponse> {
    if (payload !== undefined && payload !== null && !isObj(payload)) {
      return fail(requestId, 'BAD_REQUEST', 'payload 必须是对象');
    }
    const p = (payload ?? {}) as Record<string, unknown>;
    if (p.targetNodeId !== undefined && typeof p.targetNodeId !== 'string') {
      return fail(requestId, 'BAD_REQUEST', 'targetNodeId 必须是字符串');
    }
    if (p.maxVisits !== undefined && (typeof p.maxVisits !== 'number' || !Number.isFinite(p.maxVisits) || p.maxVisits < 1)) {
      return fail(requestId, 'BAD_REQUEST', 'maxVisits 必须是正整数');
    }
    try {
      const res = await this.reviewReportService.build({
        requestId,
        targetNodeId: typeof p.targetNodeId === 'string' ? p.targetNodeId : undefined,
        maxVisits: typeof p.maxVisits === 'number' ? Math.round(p.maxVisits) : undefined,
        onProgress: (p) => this.emit('reviewProgress', { requestId, ...p }),
      });
      const result: ReviewReportResult = { ...res, requestId };
      return ok(requestId, result);
    } catch (error) {
      if (error instanceof ReviewReportError) {
        return fail(requestId, error.code, error.message);
      }
      if (isCancelled(error)) {
        return fail(requestId, 'CANCELLED', '复盘报告已取消');
      }
      return fail(requestId, 'ENGINE_ERROR', error instanceof Error ? error.message : String(error));
    }
  }

  private handleCancelReviewReport(requestId: string, payload: CancelReviewReportPayload): GoRpcResponse {
    if (payload !== undefined && payload !== null && !isObj(payload)) {
      return fail(requestId, 'BAD_REQUEST', 'payload 必须是对象');
    }
    const p = (payload ?? {}) as Record<string, unknown>;
    if (p.targetRequestId !== undefined && typeof p.targetRequestId !== 'string') {
      return fail(requestId, 'BAD_REQUEST', 'targetRequestId 必须是字符串');
    }
    const cancelled = this.reviewReportService.cancel(typeof p.targetRequestId === 'string' ? p.targetRequestId : undefined);
    return ok(requestId, { cancelled });
  }

  private async review(requestId: string, payload: ReviewPayload): Promise<GoRpcResponse> {
    const controller = new AbortController();
    this.controllers.set(requestId, controller);
    try {
      const result = await this.coach.call('batch_review_game', (payload ?? {}) as unknown as Record<string, unknown>, {
        signal: controller.signal,
        onProgress: (progress: unknown) => this.emit('reviewProgress', progress),
      });
      if (!result.ok) return fail(requestId, result.error.code, result.error.message, result.error.details);
      this.emit('reviewDone', result.data);
      return ok(requestId, result.data);
    } catch (error) {
      if (isCancelled(error)) return fail(requestId, 'CANCELLED', '复盘已取消');
      return fail(requestId, 'ENGINE_ERROR', error instanceof Error ? error.message : String(error));
    } finally {
      this.controllers.delete(requestId);
    }
  }

  private async libraryOpen(requestId: string, payload: LibraryOpenPayload): Promise<GoRpcResponse> {
    if (!this.library) return fail(requestId, 'UNAVAILABLE', '棋谱库未启用');
    if (!payload || typeof payload.id !== 'string') return fail(requestId, 'BAD_REQUEST', 'id 必填');
    if (this.replacing) return fail(requestId, 'LIBRARY_BUSY', '已有整局替换正在进行');
    this.replacing = true;
    try {
      const loaded = await this.library.load(payload.id);
      const sgfHash = createHash('sha256').update(loaded.sgf, 'utf8').digest('hex');
      const normalized = this.replaceGameLocked(loaded.sgf);
      const result: LibraryOpenResult = { ...normalized, stamp: normalized.stamp!, entry: loaded.entry, sgfHash };
      return ok(requestId, result);
    } catch (e) {
      return fail(requestId, 'LIBRARY_ERROR', e instanceof Error ? e.message : String(e));
    } finally { this.replacing = false; }
  }

  private async libraryList(requestId: string): Promise<GoRpcResponse> {
    if (!this.library) return fail(requestId, 'UNAVAILABLE', '棋谱库未启用');
    try { return ok(requestId, { entries: await this.library.list() }); }
    catch (e) { return fail(requestId, 'LIBRARY_ERROR', e instanceof Error ? e.message : String(e)); }
  }

  private async librarySave(requestId: string, payload: { name?: string; sgf: string; source?: 'study' | 'review' | 'import'; cursorNodeId?: string; cursorPath?: Array<{ color: 'B' | 'W'; point: { x: number; y: number } | null }>; cursorMoveNumber?: number }): Promise<GoRpcResponse> {
    if (!this.library) return fail(requestId, 'UNAVAILABLE', '棋谱库未启用');
    if (!payload || typeof payload.sgf !== 'string') return fail(requestId, 'BAD_REQUEST', 'sgf 必须是字符串');
    try {
      // The exported SGF may already be stale when librarySave arrives.
      // Only a successful write of the same document and revision is clean.
      const docEpoch = this.docEpoch;
      const rev = this.game.version;
      const matchesCurrent = payload.sgf === this.game.toSgf();
      const entry = await this.library.save(payload);
      if (matchesCurrent && docEpoch === this.docEpoch && rev === this.game.version) {
        this.savedRev = rev;
      }
      return ok(requestId, entry);
    }
    catch (e) { return fail(requestId, 'LIBRARY_ERROR', e instanceof Error ? e.message : String(e)); }
  }

  private async libraryLoad(requestId: string, payload: { id: string }): Promise<GoRpcResponse> {
    if (!this.library) return fail(requestId, 'UNAVAILABLE', '棋谱库未启用');
    try { return ok(requestId, await this.library.load(payload?.id)); }
    catch (e) { return fail(requestId, 'LIBRARY_ERROR', e instanceof Error ? e.message : String(e)); }
  }

  private async libraryRename(requestId: string, payload: { id: string; name: string }): Promise<GoRpcResponse> {
    if (!this.library) return fail(requestId, 'UNAVAILABLE', '棋谱库未启用');
    if (!payload || typeof payload.id !== 'string' || typeof payload.name !== 'string') return fail(requestId, 'BAD_REQUEST', 'id/name 必填');
    try { return ok(requestId, await this.library.rename(payload.id, payload.name)); }
    catch (e) { return fail(requestId, 'LIBRARY_ERROR', e instanceof Error ? e.message : String(e)); }
  }

  private async libraryImportUrl(requestId: string, payload: { url: string; name?: string; importId?: string }): Promise<GoRpcResponse> {
    if (!this.library) return fail(requestId, 'UNAVAILABLE', '棋谱库未启用');
    if (!payload?.url || typeof payload.url !== 'string') return fail(requestId, 'BAD_REQUEST', '缺少棋谱链接 url');
    const key = payload.importId ? `import:${payload.importId}` : '';
    const controller = new AbortController();
    if (key) this.controllers.set(key, controller);
    try {
      const adapted = await fetchAndAdaptKifu(payload.url, { signal: controller.signal });
      let sgf = adapted.sgf;
      try {
        const tempGame = Game.fromSgf(sgf, { mode: 'lenient' });
        syncCanonicalEngineRules(tempGame);
        sgf = tempGame.toSgf();
      } catch { /* 解析失败时保留原始 sgf 交由 library.save 处理 */ }
      const entry = await this.library.save({ name: (payload.name ?? '').trim() || adapted.title, sgf, source: 'import' });
      return ok(requestId, { entry, platform: adapted.platform, title: adapted.title, metadata: adapted.metadata });
    } catch (e) {
      if (controller.signal.aborted) return fail(requestId, 'CANCELLED', '已取消棋谱链接导入');
      return fail(requestId, 'LIBRARY_ERROR', e instanceof Error ? e.message : String(e));
    } finally {
      if (key && this.controllers.get(key) === controller) this.controllers.delete(key);
    }
  }

  private libraryImportCancel(requestId: string, payload: { importId: string }): GoRpcResponse {
    if (!payload?.importId) return fail(requestId, 'BAD_REQUEST', 'importId 必填');
    const key = `import:${payload.importId}`;
    const controller = this.controllers.get(key);
    if (!controller) return ok(requestId, { cancelled: false });
    controller.abort();
    this.controllers.delete(key);
    return ok(requestId, { cancelled: true });
  }

  private async libraryDelete(requestId: string, payload: { id: string }): Promise<GoRpcResponse> {
    if (!this.library) return fail(requestId, 'UNAVAILABLE', '棋谱库未启用');
    try { await this.library.delete(payload?.id); return ok(requestId, { deleted: true }); }
    catch (e) { return fail(requestId, 'LIBRARY_ERROR', e instanceof Error ? e.message : String(e)); }
  }

  private async deployStatus(requestId: string): Promise<GoRpcResponse> {
    if (!this.deploy) return fail(requestId, 'UNAVAILABLE', '部署服务未启用');
    try { return ok(requestId, await this.deploy.status()); }
    catch (e) { return fail(requestId, 'DEPLOY_ERROR', e instanceof Error ? e.message : String(e)); }
  }

  private async deployInstall(requestId: string): Promise<GoRpcResponse> {
    if (!this.deploy) return fail(requestId, 'UNAVAILABLE', '部署服务未启用');
    try { return ok(requestId, await this.deploy.install()); }
    catch (e) { return fail(requestId, 'DEPLOY_ERROR', e instanceof Error ? e.message : String(e)); }
  }

  private tsumegoDestDir(): string { return path.join(os.homedir(), '.gosoul'); }

  private async tsumegoPackList(requestId: string): Promise<GoRpcResponse> {
    try { return ok(requestId, { packs: await listInstalledTsumegoPacks(this.tsumegoDestDir()) }); }
    catch (e) { return fail(requestId, 'DEPLOY_ERROR', e instanceof Error ? e.message : String(e)); }
  }

  private async tsumegoPackInstall(requestId: string, payload: { manifestJson?: string; pack?: TsumegoPackManifest; allowUnverified?: boolean }): Promise<GoRpcResponse> {
    try {
      const pack = payload?.pack ?? (payload?.manifestJson ? JSON.parse(payload.manifestJson) as TsumegoPackManifest : undefined);
      if (!pack || typeof pack !== 'object') return fail(requestId, 'BAD_REQUEST', '缺少有效的 TsumegoPackManifest');
      return ok(requestId, await installTsumegoPack({ destDir: this.tsumegoDestDir(), pack, allowUnverified: payload?.allowUnverified ?? true }));
    } catch (e) { return fail(requestId, 'DEPLOY_ERROR', e instanceof Error ? e.message : String(e)); }
  }

  private async tsumegoPackLoad(requestId: string, payload: { id: string }): Promise<GoRpcResponse> {
    if (!payload?.id) return fail(requestId, 'BAD_REQUEST', '缺少题库 id');
    try {
      const packs = await listInstalledTsumegoPacks(this.tsumegoDestDir());
      const found = packs.find((p) => p.id === payload.id);
      if (!found) return fail(requestId, 'NOT_FOUND', `未找到已安装题库：${payload.id}`);
      const sgfText = await fs.readFile(found.filePath, 'utf8');
      return ok(requestId, { id: found.id, name: found.id, version: found.version, problemCount: found.problemCount, sgfText });
    } catch (e) { return fail(requestId, 'DEPLOY_ERROR', e instanceof Error ? e.message : String(e)); }
  }

  private emit(type: string, payload: unknown): void {
    const event: GoRpcEvent = { bootId: this.bootId, docEpoch: this.docEpoch, seq: ++this.seq, type, payload, analysisRevision: this.game.analysisRevision };
    this.events.push(event);
    if (this.events.length > this.maxEvents) this.events.splice(0, this.events.length - this.maxEvents);
    for (const waiter of [...this.waiters]) {
      if (event.seq > waiter.afterSeq) {
        clearTimeout(waiter.timer);
        this.waiters.delete(waiter);
        waiter.resolve(event);
      }
    }
    for (const listener of [...this.listeners]) {
      try { listener(event); } catch { /* 订阅方异常不影响其他订阅 */ }
    }
  }
}

export function createGoRpcHost(options: GoRpcHostOptions): GoRpcHost {
  return new GoRpcHost(options);
}
