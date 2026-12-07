import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_GO_RULES,
  RulesMappingError,
  SUPPORTED_GO_RULES,
  fromKataGoRules,
  normalizeRules,
  toKataGoRules,
  type GoRules,
} from '../src/index';

const rules = (over: Partial<GoRules> = {}): GoRules => ({ scoring: 'area', ko: 'simple', suicide: false, komi: 6.5, ...over });

test('toKataGoRules: supported combinations map exactly', () => {
  assert.equal(toKataGoRules(rules()), 'chinese');
  assert.equal(toKataGoRules(rules({ scoring: 'territory' })), 'japanese');
  assert.equal(toKataGoRules(rules({ ko: 'positional', suicide: true })), 'tromp-taylor');
  assert.equal(toKataGoRules(DEFAULT_GO_RULES), 'chinese');
  assert.equal(DEFAULT_GO_RULES.komi, 7.5, '中国规则最新修订贴目为 7.5');
  assert.equal(SUPPORTED_GO_RULES.length, 3);
});

test('toKataGoRules: unsupported combinations fail explicitly (never fall back to Chinese)', () => {
  const cases: GoRules[] = [
    rules({ scoring: 'territory', ko: 'positional' }),
    rules({ ko: 'positional', suicide: false }),
    rules({ ko: 'situational' }),
    rules({ scoring: 'territory', suicide: true }),
    rules({ komi: Number.NaN }),
  ];
  for (const value of cases) {
    assert.throws(
      () => toKataGoRules(value),
      (error: unknown) => {
        assert.ok(error instanceof RulesMappingError, `expected RulesMappingError, got ${String(error)}`);
        assert.equal(error.code, 'RULES_UNSUPPORTED');
        return true;
      },
    );
  }
  assert.throws(() => toKataGoRules(rules({ scoring: 'territory', ko: 'positional' })), /不会回退为中国规则/);
});

test('fromKataGoRules: round-trips supported names, rejects everything else', () => {
  for (const name of ['chinese', 'japanese', 'tromp-taylor']) {
    const parsed = fromKataGoRules(name, 7.5);
    assert.equal(parsed.komi, 7.5);
    assert.equal(toKataGoRules(parsed), name);
  }
  assert.equal(fromKataGoRules('CN', 6.5).scoring, 'area');
  assert.equal(toKataGoRules(fromKataGoRules('JP', 6.5)), 'japanese');
  assert.equal(toKataGoRules(fromKataGoRules('TT', 0)), 'tromp-taylor');

  for (const name of ['korean', 'aga', 'bga', 'new-zealand', 'stone-scoring', 'aga-button', 'chinese-ogs', 'ing', 'goe', 'whatever']) {
    assert.throws(() => fromKataGoRules(name, 6.5), RulesMappingError, `unsupported rule ${name} must not be converted`);
  }
});

test('normalizeRules is strict: known aliases pass, unsupported names throw instead of defaulting', () => {
  assert.equal(normalizeRules('Chinese'), 'chinese');
  assert.equal(normalizeRules('japanese'), 'japanese');
  assert.equal(normalizeRules(' Tromp Taylor '), 'tromp-taylor');
  assert.throws(() => normalizeRules('Korean'), RulesMappingError);
  assert.throws(() => normalizeRules('ING'), RulesMappingError);
  assert.throws(() => normalizeRules(''), RulesMappingError);
});
