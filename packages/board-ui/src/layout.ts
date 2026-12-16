/** 纯函数布局（M2）：面板自身宽度决定形态，不读视口。 */

export type LayoutSize = 'compact' | 'regular' | 'wide';

export interface LayoutInput {
  panelW: number;
  panelH: number;
  /** 手机形态：底部面板/横屏分栏；桌面为 false。 */
  mobileShape: boolean;
  landscape?: boolean;
}

export interface LayoutResult {
  size: LayoutSize;
  /** 棋盘边长（CSS px），保证 19 路完整显示。 */
  boardSide: number;
  columns: 1 | 2;
  /** 桌面右侧控制台宽度；单列时为 0。 */
  consoleWidth: number;
  consoleCollapsed: boolean;
}

const TOPBAR = 44;
const TABS = 52;
const CONTENT_MIN = 160;
const GAP = 12;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function computeLayout(input: LayoutInput): LayoutResult {
  const panelW = Math.max(0, Math.floor(input.panelW));
  const panelH = Math.max(0, Math.floor(input.panelH));
  const size: LayoutSize = panelW < 560 ? 'compact' : panelW < 900 ? 'regular' : 'wide';
  const landscape = input.landscape ?? ((panelH > 0 && panelH < 480) || (panelW > 0 && panelH > 0 && panelW / panelH > 1.2));

  if (input.mobileShape) {
    if (landscape) {
      const boardSide = Math.max(0, Math.min(panelH - 16, Math.floor(panelW * 0.55)));
      const consoleWidth = Math.max(0, panelW - boardSide - GAP - 16);
      return { size, boardSide, columns: 2, consoleWidth, consoleCollapsed: consoleWidth < 260 };
    }
    const boardSide = Math.max(0, Math.min(panelW - 16, panelH - TOPBAR - TABS - CONTENT_MIN));
    return { size, boardSide, columns: 1, consoleWidth: 0, consoleCollapsed: true };
  }

  const consoleWidth = Math.floor(clamp(panelW * 0.36, 300, 420));
  const boardSide = Math.max(0, Math.min(panelH - TOPBAR - GAP - 16, panelW - consoleWidth - GAP * 2 - 16));
  if (boardSide < 280 || panelW < 720) {
    return { size, boardSide: Math.max(0, Math.min(panelW - 16, panelH - TOPBAR - 16)), columns: 1, consoleWidth: 0, consoleCollapsed: true };
  }
  return { size, boardSide, columns: 2, consoleWidth, consoleCollapsed: false };
}
