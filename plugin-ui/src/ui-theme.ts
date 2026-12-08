import type { EngineStatusView } from '@gosoul/board-ui';

export const THEME_TOKENS = {
  bgPanel: 'rgba(15, 23, 42, 0.72)',
  bgCard: 'rgba(2, 6, 23, 0.42)',
  bgNav: 'rgba(10, 15, 26, 0.86)',
  border: '1px solid rgba(148, 163, 184, 0.22)',
  borderSubtle: '1px solid rgba(148, 163, 184, 0.14)',
  textPrimary: '#e6edf3',
  textSecondary: 'rgba(230, 237, 243, 0.65)',
  accent: '#e8c479',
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
  minWidth: 40,
  minHeight: 40,
  padding: '0 10px',
  borderRadius: 8,
  border: '1px solid rgba(148, 163, 184, 0.28)',
  background: 'rgba(15, 23, 42, 0.68)',
  color: 'inherit',
  cursor: 'pointer',
  fontSize: 13,
} as const;

export const primaryButton = {
  ...miniButton,
  borderColor: THEME_TOKENS.accent,
  background: 'rgba(232, 196, 121, 0.18)',
  color: THEME_TOKENS.accent,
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
  ready: '#22a06b',
  restarting: '#d4a017',
  stopping: '#9aa4b2',
  failed: '#dc3b30',
};
