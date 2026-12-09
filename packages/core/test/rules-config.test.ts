import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_GO_RULES,
  RulesMappingError,
  SUPPORTED_GO_RULES,
  fromKataGoRules,
  Game,
  normalizeRules,
  resolveGameRules,
  toKataGoRules,
  type GoRules,
} from '../src/index';

const rules = (over: Partial<GoRules> = {}): GoRules => ({ scoring: 'area', ko: 'positional', suicide: false, komi: 6.5, ...over });

test('toKataGoRules: supported combinations map exactly', () => {
  assert.equal(toKataGoRules(rules()), 'chinese');
  assert.equal(toKataGoRules(rules({ scoring: 'territory', ko: 'simple' })), 'japanese');
  assert.equal(toKataGoRules(rules({ ko: 'positional', suicide: true })), 'tromp-taylor');
  assert.equal(toKataGoRules(DEFAULT_GO_RULES), 'chinese');
  assert.equal(DEFAULT_GO_RULES.komi, 7.5, '中国规则最新修订贴目为 7.5');
  assert.equal(SUPPORTED_GO_RULES.length, 3);
});

test('toKataGoRules: unsupported combinations fail explicitly (never fall back to Chinese)', () => {
  const cases: GoRules[] = [
    rules({ scoring: 'territory', ko: 'positional' }),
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

test('resolveGameRules & Game.fromSgf auto-detect rules, komi, handicap, sen, and round-trip SGF', () => {
  // 1. 中国 RU + 无 KM → chinese 7.5
  const cnNoKm = Game.fromSgf('(;GM[1]SZ[19]RU[Chinese];B[pd])');
  assert.equal(cnNoKm.info.komi, 7.5);
  assert.equal(cnNoKm.info.ruleResolution?.displayRule, 'chinese');

  // 2. 日本 RU + KM[6.5] → japanese 6.5
  const jp65 = Game.fromSgf('(;GM[1]SZ[19]RU[Japanese]KM[6.5];B[pd])');
  assert.equal(jp65.info.komi, 6.5);
  assert.equal(jp65.info.ruleResolution?.displayRule, 'japanese');

  // 3. 韩国 RU → 底层 japanese，展示 korean，往返保留 RU[Korean]
  const kr = Game.fromSgf('(;GM[1]SZ[19]RU[Korean];B[pd])');
  assert.equal(kr.info.komi, 6.5);
  assert.equal(kr.info.ruleResolution?.displayRule, 'korean');
  assert.equal(resolveGameRules({ rawRules: '韩国', hasExplicitKomi: false, handicap: 0 }).engineRules, 'japanese');
  assert.match(kr.toSgf(), /RU\[Korean\]/);

  // 4. 无 RU + KM[7.5] → chinese
  const noRu75 = Game.fromSgf('(;GM[1]SZ[19]KM[7.5];B[pd])');
  assert.equal(noRu75.info.rules, 'chinese');
  assert.equal(noRu75.info.ruleResolution?.source, 'km');

  // 5. 无 RU + KM[6.5] → japanese
  const noRu65 = Game.fromSgf('(;GM[1]SZ[19]KM[6.5];B[pd])');
  assert.equal(noRu65.info.rules, 'japanese');
  assert.equal(noRu65.info.ruleResolution?.source, 'km');

  // 6. HA[2] + AB + KM[0] + PL[W]
  const hc = Game.fromSgf('(;GM[1]SZ[19]HA[2]KM[0]AB[pd][dp]PL[W];W[dd])');
  assert.equal(hc.info.handicap, 2);
  assert.equal(hc.info.komi, 0);
  assert.equal(hc.info.ruleResolution?.handicapKind, 'handicap');
  assert.equal(hc.exportPosition().initialPlayer, 'W');
  const hcSgf = hc.toSgf();
  assert.match(hcSgf, /HA\[2\]/);
  assert.match(hcSgf, /AB\[pd\]\[dp\]/);
  assert.match(hcSgf, /PL\[W\]/);
  assert.match(hcSgf, /KM\[0\]/);

  // 7. 让先 KM[0] 无 HA
  const sen = Game.fromSgf('(;GM[1]SZ[19]KM[0];B[pd];W[dd])');
  assert.equal(sen.info.handicap, 0);
  assert.equal(sen.info.komi, 0);
  assert.equal(sen.info.ruleResolution?.handicapKind, 'sen');
  assert.equal(sen.exportPosition().initialPlayer, 'B');

  // 8. HA 与 AB 数量不一致 → 只警告不拒绝、不静默改 AB
  const mismatch = Game.fromSgf('(;GM[1]SZ[19]HA[3]KM[0]AB[pd][dp];W[dd])');
  assert.equal(mismatch.info.handicap, 3);
  assert.equal(mismatch.getSnapshot().board.flat().filter((s) => s === 'B').length, 2);
  assert.ok(mismatch.info.ruleResolution?.warnings?.some((w) => w.includes('数量不一致')));

  // 9. 无 RU 无 KM → 回退中国 7.5 + 提示
  const fb = Game.fromSgf('(;GM[1]SZ[19];B[pd])');
  assert.equal(fb.info.rules, 'chinese');
  assert.equal(fb.info.komi, 7.5);
  assert.equal(fb.info.ruleResolution?.source, 'fallback');
  assert.ok(fb.info.ruleResolution?.warnings?.some((w) => w.includes('未能从棋谱判断规则')));
});
