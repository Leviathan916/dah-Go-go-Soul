import { appendFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';
import { getLogger, provideService, mergeConfig, type CordisLikeContext, type PluginModule } from '@gosoul/dsh-adapter';
import { Game } from '@gosoul/core';
import * as coachPlugin from '@gosoul/coach';
import type { CoachDefaults } from '@gosoul/coach';
import * as katagoPlugin from '@gosoul/engine';
import type { KataGoEngine, KataGoPluginConfig } from '@gosoul/engine';
import { GoWorkbench, type WorkbenchOptions } from '@gosoul/board-ui';
import type { LiveAnalysisController, LiveOptions } from './live-analysis';
import { GoGameService } from './game-service';
import { GameLibrary } from './library';
import { DeployService } from './deploy-service';
import { mountGoRpcBridge } from './rpc/bridge';

export interface GoSuiteConfig {
  katago: Partial<KataGoPluginConfig>;
  coach: Partial<CoachDefaults>;
  live: Partial<LiveOptions>;
  /** 自动分析默认开；关闭后 UI 翻谱/落子不会自动请求分析 */
  autoAnalyze?: boolean;
  /** 空棋盘的贴目；默认 7.5（中国规则最新修订：黑贴 3¾ 子） */
  komi?: number;
  /** 启动时载入的 SGF 文本（可选；SGF 里的 KM 优先） */
  initialSgf?: string;
  /** 棋谱库目录；缺省 ~/.gosoul/library */
  libraryDir?: string;
  /** 一键部署目标目录；缺省 ~/.gosoul/runtime */
  deployDir?: string;
}

const bootLog = (message: string): void => {
  try { appendFileSync(process.env.DSH_GO_BOOT_LOG ?? join(homedir(), '.dsh-gosoul-boot.log'), `${new Date().toISOString()} ${message}\n`); } catch { /* 日志不可写不影响加载 */ }
};

export const name = 'gosoul-suite';
export const inject: string[] = [];
export const using: string[] = [];
export const Config = {
  type: 'object',
  properties: {
    katago: katagoPlugin.Config,
    coach: coachPlugin.Config,
    live: { type: 'object', properties: { maxVisits: { type: 'integer', default: 300 }, debounceMs: { type: 'integer', default: 120 } } },
    autoAnalyze: { type: 'boolean', default: true },
    komi: { type: 'number', default: 7.5 },
    initialSgf: { type: 'string' },
    libraryDir: { type: 'string' },
    deployDir: { type: 'string' },
  },
};

export interface WorkbenchService {
  live: LiveAnalysisController;
  /** 浏览器侧：挂载工作台。DSH 提供容器元素即可 */
  mount(container: HTMLElement, opts?: Partial<Pick<WorkbenchOptions, 'mode' | 'theme'>>): GoWorkbench;
}

/**
 * 总入口：依次装配 katago-service → GameService（单所有者）→ goWorkbench → goRpc。
 * 提供的服务：ctx.katago / ctx.goGame / ctx.goCoach / ctx.goWorkbench / ctx.goRpc
 */
export async function apply(ctx: CordisLikeContext, config: Partial<GoSuiteConfig> = {}): Promise<void> {
  const logger = getLogger(ctx, name);
  bootLog(`apply start pid=${process.pid}`);
  const cfg = mergeConfig<GoSuiteConfig>({ katago: {}, coach: {}, live: {}, autoAnalyze: true, komi: 7.5, initialSgf: undefined, libraryDir: undefined, deployDir: undefined }, config);

  await katagoPlugin.apply(ctx, cfg.katago);

  let game: Game;
  try { game = cfg.initialSgf ? Game.fromSgf(cfg.initialSgf) : Game.create({ komi: cfg.komi ?? 7.5 }); }
  catch (e) { logger.error(`initialSgf 解析失败，使用空棋盘: ${(e as Error).message}`); game = Game.create({ komi: cfg.komi ?? 7.5 }); }

  const engine = ctx.katago as KataGoEngine | undefined;
  if (!engine) { logger.error('katago 服务不可用，工作台未启用'); return; }

  const modelPath = engine.config?.modelPath;
  let gs: GoGameService;
  gs = new GoGameService({
    engine,
    game,
    coach: cfg.coach,
    live: cfg.live,
    autoAnalyze: cfg.autoAnalyze !== false,
    ...(modelPath ? { modelLabel: basename(modelPath) } : {}),
    library: new GameLibrary(cfg.libraryDir ? { dir: cfg.libraryDir } : {}),
    ...(engine.config?.executable && engine.config?.modelPath ? {
      deploy: new DeployService({
        sourceExecutable: engine.config.executable,
        sourceModel: engine.config.modelPath,
        ...(cfg.deployDir ? { destDir: cfg.deployDir } : {}),
      }),
    } : {}),
    onError: (e) => logger.warn(`实时分析失败: ${(e as Error).message}`),
    onReview: () => {
      void gs.coach.call('batch_review_game', {}).then((r) => logger.info(r.ok ? '整盘复盘完成' : `整盘复盘失败: ${r.error.message}`));
    },
  });

  // 单所有者：棋局/工具/实时分析/ RPC 都来自同一个 GameService。
  provideService(ctx, 'goGame', gs.game);
  provideService(ctx, 'goCoach', gs.coach);
  const service: WorkbenchService = {
    live: gs.live,
    mount: (container, opts = {}) => new GoWorkbench({ container, game: gs.game, host: gs.live, ...opts }),
  };
  provideService(ctx, 'goWorkbench', service, () => gs.dispose());
  provideService(ctx, 'goRpc', gs.rpc);

  // Web 路由同时依赖 webServer 与 connection；无 Web/认证服务时内部工具仍可用。
  const mount = (c: CordisLikeContext): (() => void) | undefined => {
    try {
      const unmount = mountGoRpcBridge(c, gs.rpc);
      bootLog(`mount result=${typeof unmount}`);
      if (unmount) logger.info('围棋 RPC 已挂到 Web：POST /api/go-katago/rpc');
      return unmount;
    } catch (error) {
      bootLog(`mount error: ${(error as Error).message}`);
      logger.error(`围棋 RPC 路由挂载失败: ${(error as Error).message}`);
      return undefined;
    }
  };
  const injectFn = (ctx as unknown as { inject?: (deps: string[], cb: (c: CordisLikeContext) => void) => unknown }).inject;
  if (typeof injectFn === 'function') {
    try {
      injectFn.call(ctx, ['webServer', 'connection'], (c: CordisLikeContext) => {
        const effect = (c as unknown as { effect?: (cb: () => (() => void) | undefined) => void }).effect;
        if (typeof effect === 'function') effect.call(c, () => mount(c));
        else mount(c);
      });
    } catch (error) {
      logger.warn(`等待 Web/认证服务失败，尝试安全挂载：${(error as Error).message}`);
      mount(ctx);
    }
  } else {
    const unmount = mount(ctx);
    if (!unmount) logger.warn('宿主没有 Web 路由，围棋工作台只能通过对话工具使用');
  }
}

export const plugin: PluginModule<GoSuiteConfig> = { name, inject, using, Config, apply };
