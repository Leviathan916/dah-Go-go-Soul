import os from 'node:os';

export interface HumanSlModelBackend {
  load(modelPath: string): Promise<void>;
  unload(): Promise<void>;
  isLoaded(): boolean;
}

export interface HumanSlManagerOptions {
  modelPath: string;
  /** 是否移动端/低内存环境（如 Android proot 容器）；启用后用完即热卸载 */
  mobileMode: boolean;
  /** 允许加载的最小系统空闲内存（MB），默认 512MB */
  minFreeMemMb?: number;
  /** 非移动端空闲自动卸载毫秒数，默认 60_000ms */
  idleUnloadMs?: number;
  /** 注入内存检测函数（便于单测） */
  getFreeMemMb?: () => number;
}

export type HumanSlLoadDecision =
  | { allowed: true }
  | { allowed: false; reason: 'insufficient-memory' | 'missing-model-path' };

/**
 * Human SL 模型按需加载与移动端热卸载管理器：
 * - 默认不加载（autoLoad = false），仅在 AI 教练主动诊断时按需加载；
 * - 加载前检查可用内存，防止移动端 OOM；
 * - 移动端（Android）诊断结束后立即热卸载释放内存，桌面端空闲超时后自动卸载。
 */
export class HumanSlManager {
  private readonly minFreeMemMb: number;
  private readonly idleUnloadMs: number;
  private readonly getFreeMemMb: () => number;
  private idleTimer: NodeJS.Timeout | null = null;
  private loaded = false;

  constructor(
    private readonly backend: HumanSlModelBackend,
    private readonly options: HumanSlManagerOptions,
  ) {
    this.minFreeMemMb = options.minFreeMemMb ?? 512;
    this.idleUnloadMs = options.idleUnloadMs ?? 60_000;
    this.getFreeMemMb = options.getFreeMemMb ?? (() => Math.floor(os.freemem() / (1024 * 1024)));
  }

  get isLoaded(): boolean {
    return this.loaded && this.backend.isLoaded();
  }

  canLoad(): HumanSlLoadDecision {
    if (!this.options.modelPath) {
      return { allowed: false, reason: 'missing-model-path' };
    }
    const freeMb = this.getFreeMemMb();
    if (freeMb < this.minFreeMemMb) {
      return { allowed: false, reason: 'insufficient-memory' };
    }
    return { allowed: true };
  }

  /**
   * 仅在 AI 教练主动诊断时调用；完成任务后务必在 finally 中调用 releaseAfterUse()。
   */
  async loadOnDemand(): Promise<HumanSlLoadDecision> {
    this.clearIdleTimer();
    if (this.isLoaded) return { allowed: true };

    const check = this.canLoad();
    if (!check.allowed) return check;

    await this.backend.load(this.options.modelPath);
    this.loaded = true;
    return { allowed: true };
  }

  async releaseAfterUse(): Promise<void> {
    if (!this.isLoaded) return;
    if (this.options.mobileMode) {
      await this.unload();
      return;
    }
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      void this.unload();
    }, this.idleUnloadMs);
    this.idleTimer.unref();
  }

  async unload(): Promise<void> {
    this.clearIdleTimer();
    if (!this.loaded && !this.backend.isLoaded()) return;
    await this.backend.unload();
    this.loaded = false;
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }
}
