import test from 'node:test';
import assert from 'node:assert/strict';

import {
  RULES_OPTIONS, SETTINGS_PRESETS, applyPreset, createSettingsState, defaultKomiForRules, displayRulesLabel, formatKomi, isDirty, nextKomiOnRuleSwitch, parseKomi,
  renderSettingsHtml, resetDraft, setDraftKomi, setDraftRules, settingsViewModel, stepKomi, syncCurrent,
  validateSettings,
} from '../src/index';

const info = (komi = 6.5, rules = 'chinese') => ({ komi, rules });

test('settings: 默认贴目 6.5 正确显示，草稿与生效值一致', () => {
  const state = createSettingsState(info());
  const vm = settingsViewModel(state);
  assert.equal(state.draftKomi, '6.5');
  assert.equal(state.draftRules, 'chinese');
  assert.equal(vm.dirty, false);
  assert.equal(vm.canApply, false);
  assert.match(vm.effectiveText, /贴目 6\.5/);
  assert.equal(formatKomi(7.5), '7.5');
  assert.equal(formatKomi(7), '7');
});

test('settings: 手动输入与快捷预设只填草稿，不改变生效值', () => {
  const base = createSettingsState(info(7.5, 'chinese'));
  const typed = setDraftKomi(base, '6.5');
  assert.equal(typed.current.komi, 7.5);
  assert.equal(isDirty(typed), true);
  assert.equal(settingsViewModel(typed).canApply, true);

  const preset = SETTINGS_PRESETS.find((p) => p.id === 'japanese')!;
  const filled = applyPreset(base, preset);
  assert.equal(filled.draftKomi, '6.5');
  assert.equal(filled.draftRules, 'japanese');
  assert.equal(filled.current.rules, 'chinese', '预设不得直接生效');
  assert.match(settingsViewModel(filled).dirtyText ?? '', /规则 中国规则（2002） → 日本规则/);

  const handicap = applyPreset(base, SETTINGS_PRESETS.find((p) => p.id === 'handicap')!);
  assert.equal(handicap.draftKomi, '0.5');
});

test('settings: 非数字 / 越界 / NaN / Infinity 一律拒绝', () => {
  for (const raw of ['', 'abc', '1e3', 'NaN', 'Infinity', '--1', '7.5目']) {
    assert.equal(parseKomi(raw).ok, false, `应拒绝 ${JSON.stringify(raw)}`);
  }
  assert.deepEqual(parseKomi('7.5'), { ok: true, value: 7.5 });
  assert.deepEqual(parseKomi('-2'), { ok: true, value: -2 });
  assert.deepEqual(parseKomi('0'), { ok: true, value: 0 });
  assert.deepEqual(parseKomi('100'), { ok: true, value: 100 });
  assert.deepEqual(parseKomi('-100'), { ok: true, value: -100 });
  assert.equal(parseKomi('100.5').ok, false);
  assert.equal(parseKomi('-100.5').ok, false);

  const state = setDraftKomi(createSettingsState(info()), '999');
  assert.ok(settingsViewModel(state).invalid);
  assert.equal(settingsViewModel(state).canApply, false);
  assert.equal(validateSettings(state)?.includes('-100'), true);
});

test('settings: 0.5 目步进、边界钳制，非法草稿从生效值起步', () => {
  const base = createSettingsState(info(6.5));
  assert.equal(stepKomi(base, 0.5).draftKomi, '7');
  assert.equal(stepKomi(base, -0.5).draftKomi, '6');
  assert.equal(stepKomi(base, 0.25).draftKomi, '6.75', '非标准步长按实际加法处理');
  const bad = setDraftKomi(base, 'abc');
  assert.equal(stepKomi(bad, 0.5).draftKomi, '7');
  assert.equal(stepKomi(setDraftKomi(base, '100'), 0.5).draftKomi, '100');
  assert.equal(stepKomi(setDraftKomi(base, '-100'), -0.5).draftKomi, '-100');
});

test('settings: 不支持/未知规则不能提交，也不出现在可选项里', () => {
  assert.deepEqual(RULES_OPTIONS.map((o) => o.value), ['chinese', 'japanese', 'tromp-taylor']);
  const state = setDraftRules(createSettingsState(info()), 'korean');
  assert.equal(isDirty(state), true);
  assert.match(validateSettings(state) ?? '', /没有精确映射/);
  const html = renderSettingsHtml(state);
  assert.match(html, /未知规则（korean）— 不支持/);
  assert.equal(settingsViewModel(state).canApply, false);
});

test('settings: 未应用草稿提示、还原、应用后才跟随生效值', () => {
  const state = createSettingsState(info(6.5));
  const dirty = setDraftKomi(state, '7.5');
  assert.equal(settingsViewModel(dirty).dirtyText, '有未应用的棋局设置（贴目 6.5 → 7.5；应用后将清空旧评估）');

  const restored = resetDraft(dirty);
  assert.equal(restored.draftKomi, '6.5');
  assert.equal(isDirty(restored), false);

  const applied = syncCurrent(dirty, info(7.5));
  assert.equal(applied.current.komi, 7.5);
  assert.equal(applied.draftKomi, '7.5', '脏草稿应用后保留用户填的值');
  assert.equal(isDirty(applied), false);
});

test('settings: 生效值被外部改动时，干净草稿自动跟随、脏草稿不动', () => {
  const clean = createSettingsState(info(6.5));
  const followed = syncCurrent(clean, info(7.5, 'japanese'));
  assert.equal(followed.draftKomi, '7.5');
  assert.equal(followed.draftRules, 'japanese');

  const dirty = setDraftKomi(clean, '9.5');
  const kept = syncCurrent(dirty, info(7.5));
  assert.equal(kept.draftKomi, '9.5');
  assert.equal(kept.current.komi, 7.5);
});

test('settings: 棋谱原始值 vs 当前生效值差异提示', () => {
  const state = createSettingsState(info(7.5, 'chinese'), { komi: 6.5, rules: 'japanese' } as never);
  const vm = settingsViewModel(state);
  assert.match(vm.sourceText ?? '', /棋谱原始：日本规则 · 贴目 6\.5/);
  assert.match(renderSettingsHtml(state), /棋谱原始/);
});

test('settings: 渲染覆盖预设、输入、规则、脏提示与转义', () => {
  const state = setDraftKomi(createSettingsState(info(6.5)), '7.5');
  state.error = '<script>alert(1)</script>';
  const html = renderSettingsHtml(state);
  assert.match(html, /data-preset="chinese"/);
  assert.match(html, /data-field="komi"/);
  assert.match(html, /data-field="rules"/);
  assert.match(html, /data-act="settings-apply"/);
  assert.match(html, /data-act="settings-restore"/);
  assert.match(html, /有未应用的棋局设置/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /id="gw-komi"/);
  assert.match(html, /aria-invalid="false"/);
});

test('settings: 折叠后只保留标题行', () => {
  const collapsed = { ...createSettingsState(info()), collapsed: true };
  const html = renderSettingsHtml(collapsed);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /data-field="komi"/);
});

test('settings: defaultKomiForRules 返回中国 7.5 与日韩 6.5 默认贴目', () => {
  assert.equal(defaultKomiForRules('chinese'), 7.5);
  assert.equal(defaultKomiForRules('japanese'), 6.5);
  assert.equal(defaultKomiForRules('tromp-taylor'), undefined);
});

test('settings: nextKomiOnRuleSwitch 在手动贴目 5.5 时切规则不被覆盖，未手动时联动默认贴目', () => {
  assert.equal(nextKomiOnRuleSwitch({ nextRules: 'japanese', currentKomiDraft: '7.5', manualKomi: false }), '6.5');
  assert.equal(nextKomiOnRuleSwitch({ nextRules: 'chinese', currentKomiDraft: '6.5', manualKomi: false }), '7.5');
  assert.equal(nextKomiOnRuleSwitch({ nextRules: 'japanese', currentKomiDraft: '5.5', manualKomi: true }), '5.5');
  assert.equal(displayRulesLabel({ rules: 'japanese', ruleResolution: { source: 'ru', displayRule: 'korean', hasExplicitKomi: true, handicapKind: 'none' } }), '韩国规则');
});
