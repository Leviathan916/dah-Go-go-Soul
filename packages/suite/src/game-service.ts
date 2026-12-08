/**
 * GoSoul 单所有者门面（go-suite 内部实现；@gosoul/game-service 只做公开转发）。
 * 谁创建它，谁就拥有棋局、引擎与实时分析；UI/HTTP/工具都通过它读写。
 */
import { Game } from '@gosoul/core';
import { createGoCoachTools, type CoachDefaults, type GoCoachTools } from '@gosoul/coach';
import type { KataGoEngine } from '@gosoul/engine';
import { DEFAULT_LIVE, LiveAnalysisController, type LiveOptions } from './live-analysis';
import { DEFAULT_LIVE_VIEW, createGoRpcHost, type GoRpcHost } from './rpc/host';
import type { GameLibrary } from './library';
import type { DeployService } from './deploy-service';
import { CommentaryService } from './commentary-service';

export interface GameServiceOptions {
  engine: KataGoEngine;
  /** 不传则按 sgf / komi 新建 */
  game?: Game;
  sgf?: string;
  komi?: number;
  coach?: Partial<CoachDefaults>;
  live?: Partial<LiveOptions>;
  autoAnalyze?: boolean;
  modelLabel?: string;
  backendLabel?: string;
  library?: GameLibrary;
  deploy?: DeployService;
  onError?: (error: unknown) => void;
  onReview?: () => void;
}

export class GoGameService {
  readonly game: Game;
  readonly engine: KataGoEngine;
  readonly coach: GoCoachTools;
  readonly commentary: CommentaryService;
  readonly live: LiveAnalysisController;
  readonly rpc: GoRpcHost;

  constructor(options: GameServiceOptions) {
    this.game = options.game
      ?? (options.sgf ? Game.fromSgf(options.sgf) : Game.create({ komi: options.komi ?? 7.5 }));
    this.engine = options.engine;
    const liveOptions: LiveOptions = { ...DEFAULT_LIVE, ...(options.live ?? {}) };
    this.commentary = new CommentaryService(this.game, this.engine);
    this.coach = createGoCoachTools({ game: this.game, engine: this.engine, defaults: options.coach, commentary: this.commentary });
    this.commentary.setVariationApplier((input) => this.coach.call('apply_variation_branch', input));
    this.live = new LiveAnalysisController(this.game, this.engine, liveOptions, {
      onError: options.onError,
      onReview: options.onReview,
    });
    this.rpc = createGoRpcHost({
      game: this.game,
      engine: this.engine,
      coach: this.coach,
      commentary: this.commentary,
      live: this.live,
      liveOptions: { ...DEFAULT_LIVE_VIEW, ...liveOptions },
      autoAnalyze: options.autoAnalyze !== false,
      ...(options.modelLabel ? { modelLabel: options.modelLabel } : {}),
      ...(options.backendLabel ? { backendLabel: options.backendLabel } : {}),
      ...(options.library ? { library: options.library } : {}),
      ...(options.deploy ? { deploy: options.deploy } : {}),
    });
  }

  dispose(): void {
    this.live.dispose();
    this.rpc.close();
  }
}
