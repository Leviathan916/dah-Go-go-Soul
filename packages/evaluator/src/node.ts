import os from 'node:os';
import {
  HumanSlManager,
  type HumanSlManagerOptions,
  type HumanSlModelBackend,
} from './human-sl-manager';
import { KataGoHumanSlBackend, type KataGoProcessControl } from './human-sl-katago';

export interface StartableStoppableEngine {
  start(): Promise<void>;
  stop(): Promise<void>;
  readonly state: string;
}

/**
 * 宿主侧 KataGoProcessControl 的具体实现（基于工厂按需拉起/关闭独立 Human SL KataGo 进程）。
 * 放在 @gosoul/evaluator/node 中，不修改 packages/engine 或 packages/suite 宿主代码。
 */
export class EngineFactoryKataGoProcessControl implements KataGoProcessControl {
  private currentEngine: StartableStoppableEngine | null = null;
  private currentModelPath: string | null = null;

  constructor(
    private readonly createEngine: (modelPath: string) => StartableStoppableEngine,
  ) {}

  get engine(): StartableStoppableEngine | null {
    return this.currentEngine;
  }

  async startWithModel(modelPath: string): Promise<void> {
    if (this.currentEngine && this.currentModelPath === modelPath && this.currentEngine.state === 'ready') {
      return;
    }
    await this.stop();
    const eng = this.createEngine(modelPath);
    await eng.start();
    this.currentEngine = eng;
    this.currentModelPath = modelPath;
  }

  async stop(): Promise<void> {
    if (!this.currentEngine) return;
    const eng = this.currentEngine;
    this.currentEngine = null;
    this.currentModelPath = null;
    await eng.stop();
  }

  isRunningWithModel(modelPath: string): boolean {
    return this.currentEngine !== null && this.currentModelPath === modelPath && this.currentEngine.state === 'ready';
  }
}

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

export function createNodeKataGoHumanSlBackend(
  createEngine: (modelPath: string) => StartableStoppableEngine,
): { control: EngineFactoryKataGoProcessControl; backend: KataGoHumanSlBackend } {
  const control = new EngineFactoryKataGoProcessControl(createEngine);
  return { control, backend: new KataGoHumanSlBackend(control) };
}

export * from './index';
export {
  computeHumanSlLogLikelihood,
  analyzeHumanSlLikeness,
  type HumanSlProfileResult,
  type HumanSlLikenessReport,
  type HumanSlAnalyzeEngine,
} from './human-sl-likeness';
