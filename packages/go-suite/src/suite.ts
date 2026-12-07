import { Game } from '@dsh-go/go-core';
import { createGoCoachTools, toolResultToText, type CoachDefaults, type GoCoachTools, type ReviewProgress, type ToolResult } from '@dsh-go/go-coach-bridge';
import { GoWorkbench, type Mode, type WorkbenchOptions } from '@dsh-go/go-board-ui';
import type { AnalysisEngine } from '@dsh-go/katago-service';
import { LiveAnalysisController, type LiveOptions } from './live-analysis';

export interface SuiteOptions {
  engine: AnalysisEngine;
  game?: Game;
  coach?: Partial<CoachDefaults>;
  live?: Partial<LiveOptions>;
  onReviewDone?: (result: ToolResult) => void;
  onReviewProgress?: (p: ReviewProgress) => void;
  onError?: (e: unknown) => void;
}

export interface GoSuite {
  game: Game;
  engine: AnalysisEngine;
  coach: GoCoachTools;
  live: LiveAnalysisController;
  /** 浏览器侧调用：在容器里挂载工作台（棋盘 + 曲线 + 模式条） */
  mountWorkbench(container: HTMLElement, opts?: Partial<Pick<WorkbenchOptions, 'mode' | 'theme'>>): GoWorkbench;
  /** 触发整盘复盘（与 UI 的“整盘复盘”按钮同一路径）；结果通过 onReviewDone 与 game.evalCache 反映到界面 */
  runReview(args?: Record<string, unknown>): Promise<ToolResult>;
  /** 就地载入 SGF（Game 对象不变）；解析失败抛错且不改动当前棋局 */
  loadSgf(text: string): Game;
}

/** 无 Cordis 依赖的组装函数：脱离 DSH 也能跑（测试、独立 demo 都用它） */
export function createGoSuite(o: SuiteOptions): GoSuite {
  const game = o.game ?? Game.create();
  const build = () => {
    const coach = createGoCoachTools({ game, engine: o.engine, defaults: o.coach });
    const live = new LiveAnalysisController(game, o.engine, o.live, {
      onError: o.onError,
      onReview: () => { void suite.runReview(); },
    });
    return { coach, live };
  };
  const parts = build();
  const suite: GoSuite = {
    get game() { return game; },
    engine: o.engine,
    get coach() { return parts.coach; },
    get live() { return parts.live; },
    mountWorkbench: (container, opts = {}) => new GoWorkbench({ container, game, host: parts.live, ...opts }),
    async runReview(args = {}) {
      const r = await parts.coach.call('batch_review_game', args, { onProgress: o.onReviewProgress });
      o.onReviewDone?.(r);
      return r;
    },
    loadSgf(text) {
      parts.live.cancelAnalysis();
      game.loadSgf(text); // 就地替换：已挂载的工作台与教练工具无需重建
      return game;
    },
  };
  return suite;
}

export { toolResultToText };
