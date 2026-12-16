import type { EngineStatusView } from '@gosoul/board-ui';

export const THEME_TOKENS = {
  bgPanel: 'rgba(13, 21, 32, 0.78)',
  bgCard: 'rgba(9, 15, 24, 0.56)',
  bgNav: 'rgba(10, 16, 26, 0.90)',
  border: '1px solid rgba(148, 163, 184, 0.20)',
  borderSubtle: '1px solid rgba(148, 163, 184, 0.13)',
  textPrimary: '#e6edf3',
  textSecondary: 'rgba(230, 237, 243, 0.65)',
  accent: '#10b981',
  accentBright: '#34d399',
  accentBg: 'rgba(16, 185, 129, 0.16)',
  wood: '#dcb35c',
  grid: '#6b4f1d',
} as const;

export const glassCard = {
  background: THEME_TOKENS.bgPanel,
  backdropFilter: 'blur(12px)',
  border: THEME_TOKENS.border,
  borderRadius: 12,
  padding: 12,
} as const;

export const subCard = {
  background: THEME_TOKENS.bgCard,
  border: THEME_TOKENS.borderSubtle,
  borderRadius: 9,
  padding: 10,
} as const;

export const miniButton = {
  minWidth: 38,
  minHeight: 38,
  padding: '0 10px',
  borderRadius: 8,
  border: '1px solid rgba(148, 163, 184, 0.25)',
  background: 'rgba(13, 21, 32, 0.72)',
  color: 'inherit',
  cursor: 'pointer',
  fontSize: 12,
} as const;

export const primaryButton = {
  ...miniButton,
  borderColor: THEME_TOKENS.accent,
  background: THEME_TOKENS.accentBg,
  color: THEME_TOKENS.accentBright,
  fontWeight: 600,
} as const;

export const ENGINE_LABEL: Record<EngineStatusView['state'], string> = {
  stopped: '未连接',
  starting: '正在启动',
  ready: '已连接',
  restarting: '正在重启',
  stopping: '正在停止',
  failed: '启动失败',
};

export const ENGINE_TONE: Record<EngineStatusView['state'], string> = {
  stopped: '#9aa4b2',
  starting: '#d4a017',
  ready: '#10b981',
  restarting: '#d4a017',
  stopping: '#9aa4b2',
  failed: '#dc3b30',
};
