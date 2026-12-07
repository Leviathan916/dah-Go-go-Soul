/**
 * dsh-adapter —— 本项目里唯一接触 Cordis / DeepSeek Harness 约定的地方。
 *
 * 其余所有包都只依赖这里的“最小结构类型”，不 import cordis。
 * 这些约定基于 Cordis 的公开用法（ctx.provide / ctx.set / ctx.on('dispose')），
 * 并做了特性探测；若 DSH 的实际 Context 不同，只需改这个文件。
 */
export interface CordisLikeContext {
  provide?(name: string, ...rest: unknown[]): unknown;
  set?(name: string, value: unknown): unknown;
  on?(event: string, listener: (...args: any[]) => unknown): unknown;
  logger?(name: string): LoggerLike;
  [key: string]: unknown;
}

export interface LoggerLike {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

/** JSON Schema 子集：给 DSH 的配置界面 / 校验器使用 */
export interface JsonSchema { [key: string]: unknown }

/** 一个 Cordis 风格的插件模块应当导出的形状 */
export interface PluginModule<Config> {
  name: string;
  /** Cordis v4 的依赖声明；v3 请使用 using（两者都导出） */
  inject?: string[] | Record<string, unknown>;
  using?: string[];
  /** 配置的 JSON Schema（DSH 可用 schemastery/zod 等包一层） */
  Config?: JsonSchema;
  apply(ctx: CordisLikeContext, config: Partial<Config>): void | Promise<void>;
}

export function getLogger(ctx: CordisLikeContext, name: string): LoggerLike {
  const made = typeof ctx.logger === 'function' ? ctx.logger(name) : undefined;
  if (made) return made;
  const p = `[${name}]`;
  return {
    debug: () => {},
    info: (...a) => console.log(p, ...a),
    warn: (...a) => console.warn(p, ...a),
    error: (...a) => console.error(p, ...a),
  };
}

/**
 * 注册服务：ctx.provide(name) 声明 → ctx.set(name, value) 赋值；
 * 都不存在时退化为直接挂属性（便于脱离 DSH 单测）。
 * 在插件被卸载（dispose）时调用 dispose()。
 */
export function provideService<T>(
  ctx: CordisLikeContext, name: string, service: T, dispose?: () => void | Promise<void>,
): void {
  let release: unknown;
  try { ctx.provide?.(name); } catch { /* 已声明 */ }
  if (typeof ctx.set === 'function') release = ctx.set(name, service);
  else ctx[name] = service;

  let disposed = false;
  const runDispose = async (): Promise<void> => {
    if (disposed) return;
    disposed = true;
    try { await dispose?.(); } finally {
      if (typeof release === 'function') (release as () => void)();
      else if (typeof ctx.set !== 'function') delete ctx[name];
    }
  };
  // Cordis 的正确清理入口是 effect 返回的 disposer；'dispose' 事件在部分禁用路径上不会触发。
  let effectInstalled = false;
  try {
    if (typeof ctx.effect === 'function') {
      ctx.effect(() => () => { void runDispose(); });
      effectInstalled = true;
    }
  } catch { /* 继续走事件兜底 */ }
  ctx.on?.('dispose', () => runDispose());
  if (!effectInstalled && typeof ctx.on !== 'function') {
    // 既没有 effect 也没有 dispose 事件：至少不要静默，让调用方知道无法自动清理。
    console.warn(`[provideService] ${name}: 宿主没有 effect/dispose，无法自动清理`);
  }
}

/** 宽容地合并配置：只取 defaults 里存在的键，丢弃 undefined */
export function mergeConfig<T extends object>(defaults: T, patch: Partial<T> | undefined): T {
  const out = { ...defaults } as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch ?? {})) if (k in defaults && v !== undefined) out[k] = v;
  return out as T;
}

export * from './rpc';
