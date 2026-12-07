import type { Evaluation } from './types';

/**
 * 每个棋谱节点的评估缓存。规则：访问数更高的结果覆盖更低的；
 * 搜索中的中间结果（isFinal=false）不会覆盖已有的最终结果。
 */
export class EvalCache {
  private map = new Map<string, Evaluation>();
  private listeners = new Set<() => void>();
  private _version = 0;

  get version(): number { return this._version; }
  get(nodeId: string): Evaluation | undefined { return this.map.get(nodeId); }
  has(nodeId: string): boolean { return this.map.has(nodeId); }
  get size(): number { return this.map.size; }

  set(nodeId: string, ev: Evaluation, opts: { force?: boolean } = {}): boolean {
    const old = this.map.get(nodeId);
    if (old && !opts.force) {
      if (old.isFinal && !ev.isFinal) return false;
      if (ev.visits < old.visits && (old.isFinal || !ev.isFinal)) return false;
    }
    this.map.set(nodeId, ev);
    this.emit();
    return true;
  }

  /**
   * 版本感知写入：只有当 isStillValid() 为真（棋局分析配置版本未变、节点仍存在）
   * 时才写入缓存，用于防止过期分析结果污染缓存（整改手册任务 2）。
   */
  setIf(nodeId: string, ev: Evaluation, isStillValid: () => boolean): boolean {
    if (!isStillValid()) return false;
    return this.set(nodeId, ev);
  }

  delete(nodeId: string): void { if (this.map.delete(nodeId)) this.emit(); }
  clear(): void { if (this.map.size) { this.map.clear(); this.emit(); } }
  entries(): IterableIterator<[string, Evaluation]> { return this.map.entries(); }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
  private emit(): void { this._version++; for (const l of [...this.listeners]) l(); }
}
