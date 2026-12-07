import { getLogger, provideService, type CordisLikeContext, type PluginModule } from '@dsh-go/dsh-adapter';
import type { Game } from '@dsh-go/go-core';
import type { AnalysisEngine } from '@dsh-go/katago-service';
import { createGoCoachTools, type CoachDefaults } from './tools';

export const name = 'go-coach-bridge';
/** 依赖：ctx.katago（katago-service 提供）与 ctx.goGame（go-suite 提供的共享棋局） */
export const inject: string[] = ['katago', 'goGame'];
export const using: string[] = inject;
export const Config = {
  type: 'object',
  properties: {
    analyzeVisits: { type: 'integer', minimum: 1, default: 200 },
    quickVisits: { type: 'integer', minimum: 5, default: 50 },
    deepVisits: { type: 'integer', minimum: 20, default: 600 },
    topN: { type: 'integer', minimum: 1, maximum: 10, default: 5 },
    keyMoves: { type: 'integer', minimum: 1, maximum: 30, default: 8 },
    pvLength: { type: 'integer', minimum: 1, maximum: 30, default: 8 },
  },
};

/** 注册 ctx.goCoach：{ definitions, call(name,args,ctx), asOpenAITools() }，由 DSH 的 Agent 运行时挂载为工具 */
export function apply(ctx: CordisLikeContext, config: Partial<CoachDefaults> = {}): void {
  const engine = ctx.katago as AnalysisEngine | undefined;
  const game = ctx.goGame as Game | undefined;
  if (!engine || !game) { getLogger(ctx, name).error('缺少依赖服务 katago / goGame，go-coach-bridge 未启用'); return; }
  provideService(ctx, 'goCoach', createGoCoachTools({ game, engine, defaults: config }));
}

export const plugin: PluginModule<CoachDefaults> = { name, inject, using, Config, apply };
