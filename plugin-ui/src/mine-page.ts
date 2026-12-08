import { RULES_OPTIONS, type EngineStatusView } from '@gosoul/board-ui';
import { ENGINE_LABEL, ENGINE_TONE, glassCard, miniButton, primaryButton } from './ui-theme';

export interface MinePageProps {
  h: typeof import('react').createElement;
  engine?: EngineStatusView;
  deploy: { status: string; message: string; version?: string; executable?: string; modelPath?: string; error?: string } | null;
  deployBusy: boolean;
  uiMode: 'mobile' | 'desktop';
  komiDraft: string;
  rulesDraft: string;
  dirty: boolean;
  onKomiChange: (v: string) => void;
  onRulesChange: (v: string) => void;
  onApplyRules: () => void;
  onResetRules: () => void;
  onEngineAction: (a: 'engineStart' | 'engineStop' | 'engineRestart') => void;
  onDeployInstall: () => void;
  onRefreshDeploy: () => void;
  onUiModeChange: (m: 'mobile' | 'desktop') => void;
  onGoLibrary: () => void;
  onImportClick: () => void;
  onExportClick: () => void;
}

export function MinePage(props: MinePageProps) {
  const { h, engine, deploy, deployBusy, uiMode, komiDraft, rulesDraft, dirty } = props;
  const engineState = engine?.state ?? 'stopped';

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
    // 1. 引擎状态与启停
    h('div', { style: glassCard },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 } },
        h('strong', { style: { fontSize: 14 } }, 'KataGo 引擎控制'),
        h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 } },
          h('i', { style: { width: 8, height: 8, borderRadius: 4, background: ENGINE_TONE[engineState] } }),
          ENGINE_LABEL[engineState])),
      h('div', { style: { fontSize: 12, opacity: 0.75, marginBottom: 8, lineHeight: 1.45 } },
        `版本：${engine?.version || '未知'} · 模型：${engine?.model || '未标注'} · 后端：${engine?.backend || '未标注'}`),
      h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
        h('button', { type: 'button', style: primaryButton, onClick: () => props.onEngineAction('engineStart'), disabled: engineState !== 'stopped' && engineState !== 'failed' }, '启动引擎'),
        h('button', { type: 'button', style: miniButton, onClick: () => props.onEngineAction('engineStop'), disabled: engineState !== 'ready' && engineState !== 'starting' }, '停止'),
        h('button', { type: 'button', style: miniButton, onClick: () => props.onEngineAction('engineRestart') }, '重启')),
      engine?.error ? h('div', { style: { marginTop: 8, fontSize: 12, color: '#ffb4a8' } }, engine.error) : null),

    // 2. 一键部署与修复
    h('div', { style: glassCard },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 } },
        h('strong', { style: { fontSize: 14 } }, '一键部署与环境修复'),
        h('span', { style: { fontSize: 12, opacity: 0.78 } }, deploy?.status ?? '未知')),
      h('div', { style: { fontSize: 12, opacity: 0.75, marginBottom: 8 } }, deploy?.message ?? '点击刷新检测本地 KataGo 运行环境。'),
      h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
        h('button', { type: 'button', style: primaryButton, disabled: deployBusy, onClick: props.onDeployInstall }, deployBusy ? '部署中…' : '一键安装 / 修复'),
        h('button', { type: 'button', style: miniButton, disabled: deployBusy, onClick: props.onRefreshDeploy }, '刷新状态')),
      deploy?.error ? h('div', { style: { marginTop: 8, fontSize: 12, color: '#ffb4a8' } }, deploy.error) : null),

    // 3. 棋局规则与贴目
    h('div', { style: glassCard },
      h('strong', { style: { fontSize: 14, display: 'block', marginBottom: 8 } }, '当前棋局规则与贴目'),
      h('div', { style: { display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 } },
        h('button', { type: 'button', style: miniButton, onClick: () => props.onKomiChange(String((Number(komiDraft) || 0) - 0.5)) }, '−0.5'),
        h('input', {
          value: komiDraft, inputMode: 'decimal',
          onChange: (e: { target: { value: string } }) => props.onKomiChange(e.target.value),
          style: { width: 92, minHeight: 40, borderRadius: 8, border: '1px solid rgba(148,163,184,0.28)', background: 'rgba(2,6,23,0.45)', color: 'inherit', textAlign: 'center' },
        }),
        h('button', { type: 'button', style: miniButton, onClick: () => props.onKomiChange(String((Number(komiDraft) || 0) + 0.5)) }, '+0.5')),
      h('select', {
        value: rulesDraft,
        onChange: (e: { target: { value: string } }) => props.onRulesChange(e.target.value),
        style: { width: '100%', minHeight: 42, borderRadius: 8, border: '1px solid rgba(148,163,184,0.28)', background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 10px', marginBottom: 8 },
      }, ...RULES_OPTIONS.map((r) => h('option', { key: r.value, value: r.value }, r.label))),
      h('div', { style: { display: 'flex', gap: 8 } },
        h('button', { type: 'button', style: primaryButton, disabled: !dirty, onClick: props.onApplyRules }, '应用设置'),
        h('button', { type: 'button', style: miniButton, onClick: props.onResetRules }, '还原'))),

    // 4. 界面布局与数据管理
    h('div', { style: glassCard },
      h('strong', { style: { fontSize: 14, display: 'block', marginBottom: 8 } }, '界面布局与数据'),
      h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 } },
        h('button', { type: 'button', style: uiMode === 'mobile' ? primaryButton : miniButton, onClick: () => props.onUiModeChange('mobile') }, '移动单栏'),
        h('button', { type: 'button', style: uiMode === 'desktop' ? primaryButton : miniButton, onClick: () => props.onUiModeChange('desktop') }, '桌面双栏')),
      h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
        h('button', { type: 'button', style: miniButton, onClick: props.onGoLibrary }, '打开棋谱库'),
        h('button', { type: 'button', style: miniButton, onClick: props.onImportClick }, '导入 SGF'),
        h('button', { type: 'button', style: miniButton, onClick: props.onExportClick }, '导出 SGF'))),

    // 5. 实验性说明
    h('div', { style: { ...glassCard, fontSize: 12, opacity: 0.72, lineHeight: 1.55 } },
      h('strong', { style: { display: 'block', marginBottom: 4, fontSize: 13 } }, '关于与实验性说明'),
      h('div', null, '• 棋力估计当前标记为「实验/未校准」，在真实对局库正式回归前仅作参考。'),
      h('div', null, '• Human SL 人类策略模型入口已隐藏，待权重与真机推理验证通过后开放。'),
      h('div', null, '• 棋魂 GoSoul 为开源围棋分析工作台，所有分析均来自本地 KataGo 引擎。')));
}
