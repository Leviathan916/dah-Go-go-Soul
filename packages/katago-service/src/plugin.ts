import { getLogger, mergeConfig, provideService, type CordisLikeContext, type PluginModule } from '@dsh-go/dsh-adapter';
import { DEFAULT_KATAGO_CONFIG, KATAGO_CONFIG_SCHEMA, validateConfig } from './config';
import { KataGoEngine } from './engine';
import type { KataGoConfig } from './types';

export type KataGoPluginConfig = KataGoConfig & { autoStart: boolean };

export const name = 'katago-service';
export const inject: string[] = [];
export const using: string[] = [];
export const Config = KATAGO_CONFIG_SCHEMA;

/** Cordis 入口：注册服务 ctx.katago（KataGoEngine），随插件卸载优雅退出子进程 */
export async function apply(ctx: CordisLikeContext, config: Partial<KataGoPluginConfig> = {}): Promise<void> {
  const logger = getLogger(ctx, name);
  const full = mergeConfig({ ...DEFAULT_KATAGO_CONFIG, autoStart: true }, config);
  const engine = new KataGoEngine(full);
  engine.on('log', (level, msg) => logger[level](msg));
  engine.on('state', (s, prev) => logger.info(`state ${prev} -> ${s}`));
  provideService(ctx, 'katago', engine, () => engine.stop());

  if (!full.autoStart) return;
  const problems = await validateConfig(full);
  if (problems.length) { logger.error(`配置不完整，未自动启动：\n- ${problems.join('\n- ')}`); return; }
  // 不阻塞插件加载：启动失败只记录日志，UI 可通过 engine.state / engine.start() 恢复
  engine.start().catch((e) => logger.error(`启动失败: ${(e as Error).message}`));
}

export const plugin: PluginModule<KataGoPluginConfig> = { name, inject, using, Config, apply };
