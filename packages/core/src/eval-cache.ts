import type { Evaluation } from './types';

/**
 * 每个棋谱节点的评估缓存。规则：访问数更高的结果覆盖更低的；
 * 搜索中的中间结果（isFinal=false）不会覆盖已有的最终结果。
 */
export class EvalCache {
  private map = new Map<string, Evaluation>();
  private listeners = new Set<(edit?: boolean, put?: boolean) => void>();
  private _version = 0;
  private readonly revisions = new Map<string, number>();
  // Save the independent evidence displaced by automatic analysis, if any.
  private readonly automatic = new Map<string, Evaluation | undefined>();
  revisionOf(id: string): number { return this.revisions.get(id) ?? 0; }

  /** Finish all removals before publishing either the Game or cache change. */
  invalidateForEdit(ids: readonly string[] | undefined, commit: () => void): void {
    const before = this.map.size;
    if (ids) {
      for (const id of ids) {
        this.automatic.delete(id);
        this.map.delete(id);
        this.revisions.delete(id);
      }
    } else {
      this.automatic.clear();
      this.map.clear();
      this.revisions.clear();
    }
    const changed = this.map.size !== before;
    if (changed) this._version++;
    commit();
    if (changed) for (const l of [...this.listeners]) l(true);
  }

  invalidateAutomatic(): void {
    if (!this.automatic.size) return;
    for (const [id, prior] of this.automatic) {
      if (prior) this.map.set(id, prior);
      else this.map.delete(id);
      this.revisions.set(id, this._version + 1);
    }
    this.automatic.clear();
    this.emit();
  }

  get version(): number { return this._version; }
  get(nodeId: string): Evaluation | undefined { return this.map.get(nodeId); }
  has(nodeId: string): boolean { return this.map.has(nodeId); }
  get size(): number { return this.map.size; }

  set(nodeId: string, ev: Evaluation, opts: { force?: boolean; automatic?: boolean } = {}): boolean {
    const old = this.map.get(nodeId);
    if (old && !opts.force) {
      if (old.isFinal && !ev.isFinal) return false;
      if (ev.visits < old.visits && (old.isFinal || !ev.isFinal)) return false;
    }
    if (opts.automatic) {
      if (!this.automatic.has(nodeId)) this.automatic.set(nodeId, old);
    } else this.automatic.delete(nodeId);
    this.revisions.set(nodeId, this._version + 1);
    this.map.set(nodeId, ev);
    this.emit(true);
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

  delete(nodeId: string): void { if (this.map.delete(nodeId)) {
    this.automatic.delete(nodeId);
    this.revisions.set(nodeId, this._version + 1);
    this.emit();
  } }
  clear(): void { if (this.map.size) { this.map.clear(); this.revisions.clear(); this.automatic.clear(); this.emit(); } }
  entries(): IterableIterator<[string, Evaluation]> { return this.map.entries(); }

  subscribe(fn: (edit?: boolean, put?: boolean) => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
  private emit(put = false): void { this._version++; for (const l of [...this.listeners]) l(undefined, put); }
}
