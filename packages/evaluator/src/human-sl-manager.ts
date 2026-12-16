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
  /**
   * 由宿主运行时注入的空闲内存检测函数（如 Node 侧使用 os.freemem）。
   * 本文件不直接引入 node:os，确保 @gosoul/evaluator 主包可安全用于浏览器打包。
   */
  getFreeMemMb?: () => number;
  /** 移动端/无注入检测函数时，是否强制要求提供内存检测才允许加载（默认 true） */
  requireMemoryCheck?: boolean;
}

export type HumanSlLoadDecision =
  | { allowed: true }
  | { allowed: false; reason: 'insufficient-memory' | 'missing-model-path' | 'memory-check-unavailable' };

/**
 * Human SL 模型按需加载与移动端热卸载管理器（纯 TS，无 node:* 依赖）：
 * - 默认不加载，仅在 AI 教练主动诊断时通过 loadOnDemand() 加载；
 * - 加载前检查可用内存，防止移动端 OOM；
 * - 移动端诊断结束后立即热卸载释放内存，桌面端空闲超时后自动卸载。
 */
export class HumanSlManager {
  private readonly minFreeMemMb: number;
  private readonly idleUnloadMs: number;
  private readonly requireMemoryCheck: boolean;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private loaded = false;

  constructor(
    private readonly backend: HumanSlModelBackend,
    private readonly options: HumanSlManagerOptions,
  ) {
    this.minFreeMemMb = options.minFreeMemMb ?? 512;
    this.idleUnloadMs = options.idleUnloadMs ?? 60_000;
    this.requireMemoryCheck = options.requireMemoryCheck ?? true;
  }

  get isLoaded(): boolean {
    return this.loaded && this.backend.isLoaded();
  }

  canLoad(): HumanSlLoadDecision {
    if (!this.options.modelPath) {
      return { allowed: false, reason: 'missing-model-path' };
    }
    if (!this.options.getFreeMemMb) {
      if (this.requireMemoryCheck) {
        return { allowed: false, reason: 'memory-check-unavailable' };
      }
      return { allowed: true };
    }
    const freeMb = this.options.getFreeMemMb();
    if (!Number.isFinite(freeMb) || freeMb < this.minFreeMemMb) {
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
    if (typeof (this.idleTimer as { unref?: () => void }).unref === 'function') {
      (this.idleTimer as { unref: () => void }).unref();
    }
  }

  async unload(): Promise<void> {
    this.clearIdleTimer();
    if (!this.loaded && !this.backend.isLoaded()) return;
    await this.backend.unload();
    this.loaded = false;
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }
}
