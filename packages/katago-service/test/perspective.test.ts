/**
 * 真实 KataGo 视角回归测试（任务 4）。
 *
 * fixture 是 2026-12-07 用真实 KataGo 1.18.2（CPU/Eigen，模型 g170-b6c96.bin.gz）
 * 抓取的原始分析响应，不是 mock。用来锁住 normalizeAnalysis 的视角归一化语义。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import type { PositionSpec } from '@dsh-go/go-core';
import { normalizeAnalysis } from '../src/index';

interface FixtureSample {
  as: 'BLACK' | 'WHITE';
  position: 'A' | 'B';
  raw: Record<string, unknown>;
}

const SAMPLES = JSON.parse(
  readFileSync(new URL('./fixtures/perspective-raw.json', import.meta.url), 'utf8'),
) as FixtureSample[];

const SIZE = { w: 19, h: 19 };
const ROWS = Array.from({ length: 15 }, (_, i) => i + 2);

function wallPosition(blackX: number, whiteX: number, next: 'B' | 'W'): PositionSpec {
  return {
    size: SIZE, komi: 0, rules: 'chinese', initialPlayer: next, moves: [], nodeIds: [],
    initialStones: [
      ...ROWS.map((y) => ({ color: 'B' as const, point: { x: blackX, y } })),
      ...ROWS.map((y) => ({ color: 'W' as const, point: { x: whiteX, y } })),
    ],
  };
}

const SPECS: Record<'A' | 'B', PositionSpec> = {
  A: wallPosition(3, 15, 'B'),
  B: wallPosition(15, 3, 'W'), // 颜色互换 + 轮次对调
};

function normalized(as: 'BLACK' | 'WHITE', position: 'A' | 'B') {
  const sample = SAMPLES.find((s) => s.as === as && s.position === position);
  assert.ok(sample, `missing fixture ${as}-${position}`);
  return normalizeAnalysis(sample.raw, SPECS[position], as);
}

function band(values: number[] | undefined, from: number, to: number): number {
  if (!values) return 0;
  let sum = 0, n = 0;
  for (let y = 0; y < SIZE.h; y++) for (let x = from; x <= to; x++) { sum += values[y * SIZE.w + x] ?? 0; n++; }
  return sum / n;
}

test('real-KataGo fixture: normalization restores Black perspective regardless of reportAs', () => {
  for (const position of ['A', 'B'] as const) {
    const black = normalized('BLACK', position);
    const white = normalized('WHITE', position);
    assert.equal(black.metadata.perspective, 'BLACK');
    assert.equal(black.ownership?.length, 361);
    assert.ok(Math.abs(black.winrate - white.winrate) <= 0.03, `${position}: winrate must be reportAs-independent`);
    assert.ok(Math.abs(black.scoreLead - white.scoreLead) <= 1, `${position}: scoreLead must be reportAs-independent`);
    assert.ok(Math.abs(band(black.ownership, 0, 2) - band(white.ownership, 0, 2)) <= 0.05);
    assert.ok(Math.abs(band(black.ownership, 16, 18) - band(white.ownership, 16, 18)) <= 0.05);
  }
});

test('real-KataGo fixture: ownership signs match the actual board', () => {
  const a = normalized('BLACK', 'A');
  const b = normalized('BLACK', 'B');
  // A：黑墙在左 → 左侧黑地；B：颜色互换 → 右侧黑地
  assert.ok(band(a.ownership, 0, 2) > 0.5);
  assert.ok(band(a.ownership, 16, 18) < -0.5);
  assert.ok(band(b.ownership, 0, 2) < -0.5);
  assert.ok(band(b.ownership, 16, 18) > 0.5);
});

test('real-KataGo fixture: colour-swapped positions are complementary after normalization', () => {
  for (const as of ['BLACK', 'WHITE'] as const) {
    const a = normalized(as, 'A');
    const b = normalized(as, 'B');
    assert.ok(Math.abs(a.winrate + b.winrate - 1) <= 0.05, `${as}: winrates must complement`);
    assert.ok(Math.abs(a.scoreLead + b.scoreLead) <= 1, `${as}: score leads must cancel`);
    assert.ok(Math.abs(band(a.ownership, 0, 2) + band(b.ownership, 0, 2)) <= 0.05);
    assert.ok(Math.abs(band(a.ownership, 16, 18) + band(b.ownership, 16, 18)) <= 0.05);
  }
});

test('real-KataGo fixture: candidate moves normalize to the same values under both reportAs modes', () => {
  for (const position of ['A', 'B'] as const) {
    const black = normalized('BLACK', position);
    const white = normalized('WHITE', position);
    const common = black.candidates.filter((c) => white.candidates.some((w) => w.gtp === c.gtp));
    assert.ok(common.length > 0, `${position}: expected overlapping top candidates`);
    for (const candidate of common) {
      const other = white.candidates.find((w) => w.gtp === candidate.gtp)!;
      assert.ok(Math.abs(candidate.winrate - other.winrate) <= 0.03, `${position}: ${candidate.gtp} winrate`);
      // 同一局面由两次独立进程分析（每个 300 visits），低访问数候选的目差存在采样噪声
      assert.ok(Math.abs(candidate.scoreLead - other.scoreLead) <= 2.5, `${position}: ${candidate.gtp} scoreLead`);
    }
  }
});
