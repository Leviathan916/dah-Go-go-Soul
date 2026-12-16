import type { HumanSlModelBackend } from './human-sl-manager';

export interface KataGoProcessControl {
  startWithModel(modelPath: string): Promise<void>;
  stop(): Promise<void>;
  isRunningWithModel(modelPath: string): boolean;
}

/**
 * 真实 KataGo Human SL 模型后端适配器（Node 侧通过子进程/引擎实例注入）。
 * 仅在 load(modelPath) 时启动/切换 Human SL 权重，unload() 时释放进程以回收内存。
 */
export class KataGoHumanSlBackend implements HumanSlModelBackend {
  private activeModelPath: string | null = null;

  constructor(private readonly control: KataGoProcessControl) {}

  async load(modelPath: string): Promise<void> {
    if (this.activeModelPath === modelPath && this.control.isRunningWithModel(modelPath)) {
      return;
    }
    if (this.activeModelPath !== null) {
      await this.control.stop();
      this.activeModelPath = null;
    }
    await this.control.startWithModel(modelPath);
    this.activeModelPath = modelPath;
  }

  async unload(): Promise<void> {
    if (this.activeModelPath === null) return;
    await this.control.stop();
    this.activeModelPath = null;
  }

  isLoaded(): boolean {
    return this.activeModelPath !== null && this.control.isRunningWithModel(this.activeModelPath);
  }
}
