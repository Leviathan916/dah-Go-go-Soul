import os from 'node:os';
import {
  HumanSlManager,
  type HumanSlManagerOptions,
  type HumanSlModelBackend,
} from './human-sl-manager';

/**
 * Node.js 侧 Human SL 管理器工厂：自动注入 os.freemem() 内存检测。
 * 仅在 Node/DSH 宿主插件（plugin-host / suite）中引入 `@gosoul/evaluator/node`，
 * 浏览器 UI 严禁直接导入本文件。
 */
export function createNodeHumanSlManager(
  backend: HumanSlModelBackend,
  options: Omit<HumanSlManagerOptions, 'getFreeMemMb'> & { getFreeMemMb?: () => number },
): HumanSlManager {
  return new HumanSlManager(backend, {
    ...options,
    getFreeMemMb: options.getFreeMemMb ?? (() => Math.floor(os.freemem() / (1024 * 1024))),
  });
}

export * from './index';
