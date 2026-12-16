/**
 * UI 会话状态（M1）：模式、控制台折叠、当前标签、本会话研究节点。
 *
 * 只保存 UI 自己的东西；当前节点由宿主 sync/navigate 持有，不在这里伪造。
 */
import type { Mode } from './modes';

export type UiTab = 'analysis' | 'variation' | 'settings';

export interface UiSessionState {
  version: 1;
  mode: Mode;
  consoleCollapsed: boolean;
  tab: UiTab;
  /** 本标签页内由 UI 创建的研究节点；不是宿主权威棋谱数据。 */
  researchNodes: string[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const UI_SESSION_KEY = 'gosoul.ui-session.v1';
const MODES: readonly Mode[] = ['review', 'research', 'kifu'];
const TABS: readonly UiTab[] = ['analysis', 'variation', 'settings'];

export function defaultUiSession(): UiSessionState {
  return { version: 1, mode: 'review', consoleCollapsed: false, tab: 'analysis', researchNodes: [] };
}

function sanitize(value: unknown): UiSessionState {
  const fallback = { ...defaultUiSession() };
  if (!value || typeof value !== 'object') return fallback;
  const v = value as Partial<UiSessionState>;
  return {
    version: 1,
    mode: MODES.includes(v.mode as Mode) ? v.mode as Mode : fallback.mode,
    consoleCollapsed: typeof v.consoleCollapsed === 'boolean' ? v.consoleCollapsed : fallback.consoleCollapsed,
    tab: TABS.includes(v.tab as UiTab) ? v.tab as UiTab : fallback.tab,
    researchNodes: Array.isArray(v.researchNodes) ? v.researchNodes.filter((n): n is string => typeof n === 'string').slice(0, 500) : [],
  };
}

export class UiSession {
  private state: UiSessionState;

  constructor(private readonly storage?: StorageLike | null) {
    this.state = this.read();
  }

  get value(): Readonly<UiSessionState> { return this.state; }

  patch(patch: Partial<Omit<UiSessionState, 'version'>>): UiSessionState {
    this.state = sanitize({ ...this.state, ...patch });
    this.write();
    return this.state;
  }

  addResearchNode(nodeId: string): void {
    if (!nodeId || this.state.researchNodes.includes(nodeId)) return;
    this.patch({ researchNodes: [...this.state.researchNodes, nodeId] });
  }

  removeResearchNode(nodeId: string): void {
    this.patch({ researchNodes: this.state.researchNodes.filter((id) => id !== nodeId) });
  }

  reset(): void {
    this.state = defaultUiSession();
    try { this.storage?.removeItem(UI_SESSION_KEY); } catch { /* 隐私模式 */ }
  }

  private read(): UiSessionState {
    try {
      const raw = this.storage?.getItem(UI_SESSION_KEY);
      return raw ? sanitize(JSON.parse(raw)) : defaultUiSession();
    } catch { return defaultUiSession(); }
  }

  private write(): void {
    try { this.storage?.setItem(UI_SESSION_KEY, JSON.stringify(this.state)); } catch { /* 配额/隐私模式 */ }
  }
}
