import { RULES_OPTIONS, SETTINGS_PRESETS, type EngineStatusView, type SettingsPreset } from '@gosoul/board-ui';
import { ENGINE_LABEL, ENGINE_TONE, glassCard, miniButton, primaryButton } from './ui-theme';

export interface MinePageProps {
  React: typeof import('react');
  h: typeof import('react').createElement;
  onLlmCall: (type: string, payload?: unknown) => Promise<unknown>;
  engine?: EngineStatusView;
  deploy: { status: string; message: string; version?: string; executable?: string; modelPath?: string; error?: string } | null;
  deployBusy: boolean;
  uiMode: 'mobile' | 'desktop';
  komiDraft: string;
  rulesDraft: string;
  manualKomi?: boolean;
  dirty: boolean;
  onKomiChange: (v: string) => void;
  onRulesChange: (v: string) => void;
  onPresetSelect?: (preset: SettingsPreset) => void;
  onApplyRules: () => void;
  onResetRules: () => void;
  onEngineAction: (a: 'engineStart' | 'engineStop' | 'engineRestart') => void;
  onDeployInstall: () => void;
  onRefreshDeploy: () => void;
  onUiModeChange: (m: 'mobile' | 'desktop') => void;
}

export function MinePage(props: MinePageProps) {
  const { React, h, engine, deploy, deployBusy, uiMode, komiDraft, rulesDraft, manualKomi, dirty } = props;
  const engineState = engine?.state ?? 'stopped';
  const [llmProvider, setLlmProvider] = React.useState('none');
  const [llmBase, setLlmBase] = React.useState('');
  const [llmModel, setLlmModel] = React.useState('');
  const [llmKey, setLlmKey] = React.useState('');
  const [llmStatus, setLlmStatus] = React.useState('');
  const [llmBusy, setLlmBusy] = React.useState(false);

  const refreshLlm = async (): Promise<void> => {
    try {
      const res = await props.onLlmCall('commentaryLlmConfig', { action: 'get' }) as { config?: { provider?: string; baseUrl?: string; model?: string; enabled?: boolean; hasKey?: boolean } };
      const c = res.config;
      if (!c) return;
      setLlmProvider(c.provider ?? 'none');
      setLlmBase(c.baseUrl ?? '');
      setLlmModel(c.model ?? '');
      setLlmStatus(c.enabled ? `已启用 · Key ${c.hasKey ? '已保存' : '未保存'}` : '未启用（无外发）');
    } catch (e) { setLlmStatus(e instanceof Error ? e.message : String(e)); }
  };
  React.useEffect(() => { void refreshLlm(); }, []);

  const saveLlm = async (): Promise<void> => {
    setLlmBusy(true); setLlmStatus('保存中…');
    try {
      await props.onLlmCall('commentaryLlmConfig', {
        action: 'set', provider: llmProvider === 'none' ? 'none' : llmProvider,
        ...(llmBase ? { baseUrl: llmBase } : {}), ...(llmModel ? { model: llmModel } : {}), ...(llmKey ? { apiKey: llmKey } : {}),
      });
      setLlmKey('');
      await refreshLlm();
      setLlmStatus('已保存到 ~/.gosoul/llm.json');
    } catch (e) { setLlmStatus(e instanceof Error ? e.message : String(e)); } finally { setLlmBusy(false); }
  };

  const testLlm = async (): Promise<void> => {
    setLlmBusy(true); setLlmStatus('测试中…');
    try {
      const res = await props.onLlmCall('commentaryLlmConfig', { action: 'test' }) as { result?: { ok?: boolean; message?: string; provider?: string } };
      setLlmStatus(res.result?.ok ? `连接成功 · ${res.result.provider ?? ''}` : `失败：${res.result?.message ?? '未知'}`);
    } catch (e) { setLlmStatus(e instanceof Error ? e.message : String(e)); } finally { setLlmBusy(false); }
  };

  const disableLlm = async (): Promise<void> => {
    setLlmBusy(true);
    try { await props.onLlmCall('commentaryLlmConfig', { action: 'set', provider: 'none' }); setLlmProvider('none'); setLlmKey(''); setLlmStatus('已关闭外发'); }
    catch (e) { setLlmStatus(e instanceof Error ? e.message : String(e)); } finally { setLlmBusy(false); }
  };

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
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 } },
        h('strong', { style: { fontSize: 14 } }, '当前棋局规则与贴目'),
        manualKomi ? h('span', { style: { fontSize: 10, padding: '2px 6px', borderRadius: 999, background: 'rgba(56,189,248,0.18)', color: '#7dd3fc' } }, '手动贴目') : null),
      h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 } },
        ...SETTINGS_PRESETS.map((preset) => {
          const active = rulesDraft === preset.rules && Number(komiDraft) === preset.komi;
          return h('button', {
            key: preset.id,
            type: 'button',
            style: active ? primaryButton : miniButton,
            onClick: () => {
              if (props.onPresetSelect) props.onPresetSelect(preset);
              else { props.onKomiChange(String(preset.komi)); props.onRulesChange(preset.rules); }
            },
          }, preset.label);
        })),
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
        style: { width: '100%', minHeight: 42, borderRadius: 8, border: '1px solid rgba(148,163,184,0.28)', background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 10px', marginBottom: 6 },
      }, ...RULES_OPTIONS.map((r) => h('option', { key: r.value, value: r.value }, r.label))),
      (() => {
        const note = RULES_OPTIONS.find((r) => r.value === rulesDraft)?.note;
        return note ? h('div', { style: { fontSize: 11, opacity: 0.72, marginBottom: 8 } }, note) : null;
      })(),
      h('div', { style: { display: 'flex', gap: 8 } },
        h('button', { type: 'button', style: primaryButton, disabled: !dirty, onClick: props.onApplyRules }, '应用设置'),
        h('button', { type: 'button', style: miniButton, onClick: props.onResetRules }, '还原'))),

    // 4. 界面布局
    h('div', { style: glassCard },
      h('strong', { style: { fontSize: 14, display: 'block', marginBottom: 8 } }, '界面布局模式'),
      h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
        h('button', { type: 'button', style: uiMode === 'mobile' ? primaryButton : miniButton, onClick: () => props.onUiModeChange('mobile') }, '移动单栏'),
        h('button', { type: 'button', style: uiMode === 'desktop' ? primaryButton : miniButton, onClick: () => props.onUiModeChange('desktop') }, '桌面双栏'))),

    // 5. AI 讲解 LLM 配置
    h('div', { style: glassCard },
      h('strong', { style: { fontSize: 14, display: 'block', marginBottom: 8 } }, 'AI 讲解 · LLM 配置'),
      h('div', { style: { fontSize: 11, opacity: 0.72, marginBottom: 8, lineHeight: 1.5 } },
        'Key 只保存在宿主的 ~/.gosoul/llm.json；不写入仓库、不返回前端。无配置时只显示确定性事实与 PV。'),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 6, marginBottom: 8 } },
        h('select', { value: llmProvider, onChange: (e: { target: { value: string } }) => setLlmProvider(e.target.value), style: { minHeight: 36, borderRadius: 7, border: '1px solid rgba(148,163,184,0.28)', background: 'rgba(2,6,23,0.55)', color: 'inherit' } },
          h('option', { value: 'none' }, '关闭外发'),
          h('option', { value: 'openai' }, 'OpenAI 兼容 / DeepSeek / 本地'),
          h('option', { value: 'anthropic' }, 'Anthropic Claude'),
          h('option', { value: 'gemini' }, 'Google Gemini')),
        h('input', { value: llmBase, placeholder: 'Base URL（OpenAI 兼容）', onChange: (e: { target: { value: string } }) => setLlmBase(e.target.value), style: { minHeight: 36, borderRadius: 7, border: '1px solid rgba(148,163,184,0.28)', background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 8px', fontSize: 11 } }),
        h('input', { value: llmModel, placeholder: 'Model', onChange: (e: { target: { value: string } }) => setLlmModel(e.target.value), style: { minHeight: 36, borderRadius: 7, border: '1px solid rgba(148,163,184,0.28)', background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 8px', fontSize: 11 } }),
        h('input', { value: llmKey, placeholder: 'API Key（已保存可留空）', type: 'password', onChange: (e: { target: { value: string } }) => setLlmKey(e.target.value), style: { minHeight: 36, borderRadius: 7, border: '1px solid rgba(148,163,184,0.28)', background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 8px', fontSize: 11 } })),
      h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
        h('button', { type: 'button', style: primaryButton, disabled: llmBusy, onClick: () => void saveLlm() }, '保存'),
        h('button', { type: 'button', style: miniButton, disabled: llmBusy, onClick: () => void testLlm() }, '测试连接'),
        h('button', { type: 'button', style: miniButton, disabled: llmBusy, onClick: () => void disableLlm() }, '关闭外发')),
      llmStatus ? h('div', { style: { marginTop: 6, fontSize: 11, opacity: 0.72 } }, llmStatus) : null),

    // 6. 实验性说明
    h('div', { style: { ...glassCard, fontSize: 12, opacity: 0.72, lineHeight: 1.55 } },
      h('strong', { style: { display: 'block', marginBottom: 4, fontSize: 13 } }, '关于与实验性说明'),
      h('div', null, '• 棋力估计当前标记为「实验/未校准」，在真实对局库正式回归前仅作参考。'),
      h('div', null, '• Human SL 人类策略模型入口已隐藏，待权重与真机推理验证通过后开放。'),
      h('div', null, '• 棋魂 GoSoul 为开源围棋分析工作台，所有分析均来自本地 KataGo 引擎。')));
}
