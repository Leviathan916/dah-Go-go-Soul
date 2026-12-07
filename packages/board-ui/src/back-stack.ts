/**
 * 返回栈（M1）：统一消费 Esc、视图内返回、系统返回的优先级。
 *
 * 优先级：弹窗 > 抽屉/浮层 > 子视图 > 面板。
 * 同一层内后注册者先关闭；close() 返回 false 表示“这次返回没消费”，继续留在栈里。
 */

export type BackLayer = 'popup' | 'overlay' | 'subview' | 'panel';

const LAYER_ORDER: readonly BackLayer[] = ['popup', 'overlay', 'subview', 'panel'];

export interface BackEntry {
  id: string;
  layer: BackLayer;
  /** 返回 true/void 表示已消费并应出栈；false 表示不消费、保留。 */
  close: () => boolean | void;
}

export class BackStack {
  private entries: BackEntry[] = [];

  get size(): number { return this.entries.length; }

  /** 注册一层；同 id 旧条目会被替换。返回移除函数（幂等）。 */
  push(entry: BackEntry): () => void {
    this.remove(entry.id);
    this.entries.push(entry);
    return () => { this.remove(entry.id); };
  }

  remove(id: string): boolean {
    const before = this.entries.length;
    this.entries = this.entries.filter((entry) => entry.id !== id);
    return this.entries.length !== before;
  }

  clear(): void { this.entries = []; }

  /** 当前应被返回操作消费的条目。 */
  top(): BackEntry | undefined {
    for (const layer of LAYER_ORDER) {
      for (let i = this.entries.length - 1; i >= 0; i--) {
        if (this.entries[i]!.layer === layer) return this.entries[i];
      }
    }
    return undefined;
  }

  /** 消费一次返回；没有条目返回 false。 */
  handle(): boolean {
    const entry = this.top();
    if (!entry) return false;
    const consumed = entry.close();
    if (consumed === false) return false;
    this.remove(entry.id);
    return true;
  }
}

/** 题目所说的“面板打开时 pushState 一次”的哨兵；仅在顶层时回退。 */
export interface HistorySentinel {
  push(): void;
  /** 尝试消费浏览器返回；只有哨兵仍在栈顶才 history.back()。 */
  consume(onBack: () => boolean): boolean;
}

export function createHistorySentinel(win: Pick<Window, 'history'>): HistorySentinel {
  let armed = false;
  return {
    push(): void {
      if (armed) return;
      try { win.history.pushState({ gosoulSentinel: true }, ''); armed = true; } catch { /* 宿主路由不可控 */ }
    },
    consume(onBack: () => boolean): boolean {
      if (!armed) return false;
      armed = false;
      const consumed = onBack();
      if (consumed) {
        try { win.history.back(); } catch { /* 忽略 */ }
      }
      return consumed;
    },
  };
}
