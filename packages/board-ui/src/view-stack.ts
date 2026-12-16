/** 面板内视图栈（M1）：工作台 → 设置/引擎/棋谱菜单；切换视图不重建棋局代理。 */

export type ViewId = 'workbench' | 'settings' | 'engine' | 'kifu';

const ROOT: ViewId = 'workbench';

export class ViewStack {
  private views: ViewId[] = [ROOT];
  private listeners = new Set<(view: ViewId) => void>();

  get current(): ViewId { return this.views[this.views.length - 1]!; }
  get depth(): number { return this.views.length; }
  get trail(): readonly ViewId[] { return this.views; }

  open(view: ViewId): boolean {
    if (view === this.current) return false;
    this.views.push(view);
    this.emit();
    return true;
  }

  /** 返回上一层；已在根视图返回 false（由 BackStack 决定是否关面板）。 */
  back(): boolean {
    if (this.views.length <= 1) return false;
    this.views.pop();
    this.emit();
    return true;
  }

  reset(): void {
    this.views = [ROOT];
    this.emit();
  }

  subscribe(listener: (view: ViewId) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private emit(): void {
    for (const listener of [...this.listeners]) {
      try { listener(this.current); } catch { /* 单个视图渲染异常不影响栈 */ }
    }
  }
}
