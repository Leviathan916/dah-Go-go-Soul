/**
 * 棋局设置面板：贴目 + 规则。
 *
 * 设计约束（实施书 §3）：
 *  - 只能使用 normalizeRules() 精确支持的规则，绝不把未知规则提交后再静默回退；
 *  - 预置胶囊只填充草稿，必须点 [应用设置] 才生效；
 *  - 未应用的草稿要有醒目提示与 [还原]；
 *  - 输入每个字符都不触发分析，只在应用时提交。
 *
 * 这里把“状态变更”写成纯函数，便于在没有浏览器的环境里测试；
 * 真正的 DOM 事件由 Workbench 统一委托。
 */
import { escapeXml } from './geometry';
import type { GameInfo } from '@gosoul/core';
import type { WorkbenchSettings } from './contracts';

export interface RulesOption {
  value: string;
  label: string;
  note: string;
}

/**
 * 当前 go-core 只建立了 3 组精确映射（area/simple、territory/simple、area/positional）。
 * 其它规则（korean/aga/bga/new-zealand/stone-scoring/aga-button）没有精确映射，
 * 按实施书要求不放进下拉框 —— 宁缺毋滥，避免“提交后静默变中国规则”。
 */
export const RULES_OPTIONS: readonly RulesOption[] = [
  { value: 'chinese', label: '中国规则（2002）', note: '2002 数子法，贴 3¾ 子（7.5 目）' },
  { value: 'japanese', label: '日本规则', note: '日韩数目法（空地 + 提子 + 死子，不计公气），常见 6.5 目' },
  { value: 'tromp-taylor', label: 'Tromp-Taylor', note: '逻辑定义规则，允许自杀' },
];

export interface SettingsPreset {
  id: 'chinese' | 'japanese' | 'handicap';
  label: string;
  komi: number;
  rules: string;
}

export const SETTINGS_PRESETS: readonly SettingsPreset[] = [
  { id: 'chinese', label: '中国 2002 · 7.5 目', komi: 7.5, rules: 'chinese' },
  { id: 'japanese', label: '日韩 6.5 目', komi: 6.5, rules: 'japanese' },
  { id: 'handicap', label: '让子 0.5 目', komi: 0.5, rules: 'chinese' },
];

export interface SettingsPanelState {
  /** 当前生效值 */
  current: WorkbenchSettings;
  /** SGF 自带的原始值（可能缺省） */
  source?: WorkbenchSettings;
  /** 草稿的原始输入（字符串，保留用户输入过程） */
  draftKomi: string;
  draftRules: string;
  /** 应用时发现的错误（行内展示） */
  error?: string;
  applying?: boolean;
  collapsed?: boolean;
}

export interface SettingsViewModel {
  effectiveText: string;
  sourceText: string | null;
  dirty: boolean;
  dirtyText: string | null;
  invalid: string | null;
  canApply: boolean;
  komiValue: string;
  rulesValue: string;
  collapsible: boolean;
  error: string | null;
}

/** SGF/KataGo 里的规则别名 → 面板下拉值（无法识别时原样返回） */
export function canonicalRule(value: string): string {
  const key = value.trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (key === 'cn' || key === 'chinese') return 'chinese';
  if (key === 'jp' || key === 'japanese') return 'japanese';
  if (key === 'tt' || key === 'tromptaylor' || key === 'tromp-taylor') return 'tromp-taylor';
  return value;
}

export function rulesLabel(value: string): string {
  const canonical = canonicalRule(value);
  return RULES_OPTIONS.find((option) => option.value === canonical)?.label ?? `未知规则（${value}）`;
}

export function displayRulesLabel(info: Pick<GameInfo, 'rules' | 'ruleResolution'>): string {
  if (info.ruleResolution?.displayRule === 'korean') return '韩国规则';
  return rulesLabel(info.rules);
}

export function nextKomiOnRuleSwitch(opts: {
  nextRules: string;
  currentKomiDraft: string;
  manualKomi: boolean;
}): string {
  if (opts.manualKomi) return opts.currentKomiDraft;
  const def = defaultKomiForRules(opts.nextRules);
  return def !== undefined ? formatKomi(def) : opts.currentKomiDraft;
}

export function defaultKomiForRules(rules: string): number | undefined {
  const canonical = canonicalRule(rules);
  if (canonical === 'chinese') return 7.5;
  if (canonical === 'japanese') return 6.5;
  return undefined;
}

export function rulesSupported(value: string): boolean {
  return RULES_OPTIONS.some((option) => option.value === canonicalRule(value));
}

export function formatKomi(komi: number): string {
  if (!Number.isFinite(komi)) return '—';
  return String(Math.round(komi * 100) / 100);
}

export function createSettingsState(info: Pick<GameInfo, 'komi' | 'rules'>, sourceInfo?: Partial<GameInfo>): SettingsPanelState {
  const source = sourceInfo && Number.isFinite(sourceInfo.komi) && typeof sourceInfo.rules === 'string'
    ? { komi: sourceInfo.komi as number, rules: sourceInfo.rules }
    : undefined;
  return {
    current: { komi: info.komi, rules: info.rules },
    ...(source ? { source } : {}),
    draftKomi: formatKomi(info.komi),
    draftRules: canonicalRule(info.rules),
    collapsed: false,
  };
}

/** 贴目输入校验：必须是 -100..100 的有限数字 */
export function parseKomi(raw: string): { ok: true; value: number } | { ok: false; error: string } {
  const text = raw.trim();
  if (text === '') return { ok: false, error: '贴目不能为空' };
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return { ok: false, error: '贴目必须是数字（支持小数与负贴目）' };
  const value = Number(text);
  if (!Number.isFinite(value)) return { ok: false, error: '贴目必须是有限数字（不能是 NaN / Infinity）' };
  if (value < -100 || value > 100) return { ok: false, error: '贴目必须在 -100 到 100 之间' };
  return { ok: true, value };
}

export function setDraftKomi(state: SettingsPanelState, raw: string): SettingsPanelState {
  return { ...state, draftKomi: raw, error: undefined };
}

export function setDraftRules(state: SettingsPanelState, rules: string): SettingsPanelState {
  return { ...state, draftRules: rules, error: undefined };
}

/** [−] / [+] 以 0.5 目为步进；当前值非法时从生效值起步 */
export function stepKomi(state: SettingsPanelState, delta: number): SettingsPanelState {
  const parsed = parseKomi(state.draftKomi);
  const base = parsed.ok ? parsed.value : state.current.komi;
  const next = Math.max(-100, Math.min(100, Math.round((base + delta) * 100) / 100));
  return { ...state, draftKomi: formatKomi(next), error: undefined };
}

export function applyPreset(state: SettingsPanelState, preset: SettingsPreset): SettingsPanelState {
  return { ...state, draftKomi: formatKomi(preset.komi), draftRules: preset.rules, error: undefined };
}

export function resetDraft(state: SettingsPanelState): SettingsPanelState {
  return { ...state, draftKomi: formatKomi(state.current.komi), draftRules: canonicalRule(state.current.rules), error: undefined };
}

export function syncCurrent(state: SettingsPanelState, info: Pick<GameInfo, 'komi' | 'rules'>): SettingsPanelState {
  const next = { ...state, current: { komi: info.komi, rules: info.rules } };
  // 生效值变化后，草稿若本来等于旧生效值就跟随更新；用户已经改过的草稿保持不动
  const wasClean = state.draftKomi === formatKomi(state.current.komi) && canonicalRule(state.draftRules) === canonicalRule(state.current.rules);
  return wasClean ? { ...next, draftKomi: formatKomi(info.komi), draftRules: canonicalRule(info.rules), error: undefined } : next;
}

export function isDirty(state: SettingsPanelState): boolean {
  const parsed = parseKomi(state.draftKomi);
  if (!parsed.ok) return true;
  return parsed.value !== state.current.komi || canonicalRule(state.draftRules) !== canonicalRule(state.current.rules);
}

/** 应用前的完整校验：返回 null 表示可以提交 */
export function validateSettings(state: SettingsPanelState): string | null {
  const parsed = parseKomi(state.draftKomi);
  if (!parsed.ok) return parsed.error;
  if (!rulesSupported(state.draftRules)) {
    return `规则「${state.draftRules}」没有精确映射到 KataGo，不能提交（请从下拉框选择支持的规则）`;
  }
  return null;
}

export function settingsViewModel(state: SettingsPanelState): SettingsViewModel {
  const parsed = parseKomi(state.draftKomi);
  const dirty = isDirty(state);
  const invalid = validateSettings(state);
  const effectiveText = `当前生效：${rulesLabel(state.current.rules)} · 贴目 ${formatKomi(state.current.komi)}`;
  let sourceText: string | null = null;
  if (state.source && (state.source.komi !== state.current.komi || state.source.rules !== state.current.rules)) {
    sourceText = `棋谱原始：${rulesLabel(state.source.rules)} · 贴目 ${formatKomi(state.source.komi)}`;
  }
  let dirtyText: string | null = null;
  if (dirty) {
    const changes: string[] = [];
    if (parsed.ok && parsed.value !== state.current.komi) {
      changes.push(`贴目 ${formatKomi(state.current.komi)} → ${formatKomi(parsed.value)}`);
    } else if (!parsed.ok) {
      changes.push(`贴目 ${formatKomi(state.current.komi)} → ${state.draftKomi || '（空）'}`);
    }
    if (canonicalRule(state.draftRules) !== canonicalRule(state.current.rules)) {
      changes.push(`规则 ${rulesLabel(state.current.rules)} → ${rulesLabel(state.draftRules)}`);
    }
    dirtyText = `有未应用的棋局设置（${changes.join('，')}；应用后将清空旧评估）`;
  }
  return {
    effectiveText,
    sourceText,
    dirty,
    dirtyText,
    invalid: parsed.ok ? null : parsed.error,
    canApply: dirty && invalid === null && !state.applying,
    komiValue: state.draftKomi,
    rulesValue: state.draftRules,
    collapsible: true,
    error: state.error ?? null,
  };
}

export function renderSettingsHtml(state: SettingsPanelState): string {
  const vm = settingsViewModel(state);
  const expanded = !state.collapsed;
  const presetButtons = SETTINGS_PRESETS.map((preset) => {
    const active = state.draftKomi === formatKomi(preset.komi) && canonicalRule(state.draftRules) === preset.rules;
    return `<button type="button" class="gw-pill" data-act="settings-preset" data-preset="${preset.id}"` +
      `${active ? ' aria-pressed="true"' : ''} title="${escapeXml(preset.rules)} / ${formatKomi(preset.komi)}">${escapeXml(preset.label)}</button>`;
  }).join('');
  const ruleOptions = RULES_OPTIONS.map((option) =>
    `<option value="${escapeXml(option.value)}"${option.value === canonicalRule(state.draftRules) ? ' selected' : ''}>${escapeXml(option.label)} — ${escapeXml(option.note)}</option>`,
  ).join('');
  const unsupported = rulesSupported(state.draftRules) ? ''
    : `<option value="${escapeXml(state.draftRules)}" selected>未知规则（${escapeXml(state.draftRules)}）— 不支持</option>`;
  const body = expanded ? `
    <div class="gw-presets" role="group" aria-label="快捷预设">${presetButtons}</div>
    <div class="gw-form-row">
      <label class="gw-field-label" for="gw-komi">贴目</label>
      <div class="gw-stepper">
        <button type="button" class="gw-step" data-act="komi-dec" aria-label="贴目减 0.5" ${state.applying ? 'disabled' : ''}>−</button>
        <input id="gw-komi" class="gw-input" type="text" inputmode="decimal" data-field="komi"
          value="${escapeXml(vm.komiValue)}" aria-invalid="${vm.invalid ? 'true' : 'false'}"
          ${vm.invalid ? `aria-describedby="gw-komi-error"` : ''} ${state.applying ? 'disabled' : ''} />
        <button type="button" class="gw-step" data-act="komi-inc" aria-label="贴目加 0.5" ${state.applying ? 'disabled' : ''}>＋</button>
      </div>
      <span class="gw-field-hint">0.5 目步进，可手动输入 −100 ～ 100</span>
    </div>
    <div class="gw-form-row">
      <label class="gw-field-label" for="gw-rules">规则</label>
      <select id="gw-rules" class="gw-input gw-select" data-field="rules" ${state.applying ? 'disabled' : ''}>
        ${ruleOptions}${unsupported}
      </select>
    </div>
    ${vm.invalid ? `<div class="gw-form-error" id="gw-komi-error" role="alert">${escapeXml(vm.invalid)}</div>` : ''}
    <div class="gw-current">${escapeXml(vm.effectiveText)}</div>
    ${vm.sourceText ? `<div class="gw-source">${escapeXml(vm.sourceText)}</div>` : ''}
    ${vm.dirtyText ? `<div class="gw-dirty" role="status"><span>${escapeXml(vm.dirtyText)}</span>
      <span class="gw-dirty-actions"><button type="button" class="gw-btn" data-act="settings-restore" ${state.applying ? 'disabled' : ''}>还原</button>
      <button type="button" class="gw-btn gw-primary" data-act="settings-apply" ${vm.canApply ? '' : 'disabled'}>${state.applying ? '应用中…' : '应用设置'}</button></span></div>` : ''}
    ${vm.error ? `<div class="gw-form-error" role="alert">${escapeXml(vm.error)}</div>` : ''}
  ` : '';
  return `<section class="gw-card gw-settings" data-gw-settings>
    <div class="gw-card-head">
      <span class="gw-card-title">棋局设置</span>
      <button type="button" class="gw-icon" data-act="settings-toggle" aria-expanded="${expanded}" aria-label="${expanded ? '收起棋局设置' : '展开棋局设置'}">${expanded ? '▾' : '▸'}</button>
    </div>
    ${body}
  </section>`;
}
