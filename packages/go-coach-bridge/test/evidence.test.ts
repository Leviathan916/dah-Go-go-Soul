import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { Game, pointToSgf, type Evaluation, type PositionSpec } from '@dsh-go/go-core';
import type { AnalysisEngine } from '@dsh-go/katago-service';
import { EvidenceCollector, createGoCoachTools, EVIDENCE_TYPES } from '../src/index';
import { mkEngine } from '../../katago-service/test/helpers';

const sgfOf = (n: number): string => '(;GM[1]SZ[19]KM[7.5]RU[Chinese]PB[甲]PW[乙]' +
  Array.from({ length: n }, (_, i) => `;${i % 2 ? 'W' : 'B'}[${pointToSgf({ x: i % 10, y: 2 * Math.floor(i / 10) + 1 })}]`).join('') + ')';

const evidenceOf = (data: Record<string, unknown>): Array<{ type: string; sourceTurn: number; description: string }> =>
  data.evidence as Array<{ type: string; sourceTurn: number; description: string }>;

function assertEvidenceShape(evidence: Array<{ type: string; sourceTurn: number; description: string }>): void {
  assert.ok(evidence.length > 0, 'evidence must not be empty');
  for (const item of evidence) {
    assert.ok(EVIDENCE_TYPES.includes(item.type as never), `unknown evidence type ${item.type}`);
    assert.equal(Number.isInteger(item.sourceTurn), true, 'sourceTurn must be an integer');
    assert.ok(item.description.trim().length > 0, 'description must not be empty');
  }
}

test('EvidenceCollector: typed items, explicit life-and-death only when caller verifies it', () => {
  const collector = new EvidenceCollector(7);
  collector.board('第 7 手局面').winrate('胜率 60%').score('目差 +2').candidate('首选 D4').pv('D4 Q16').ownership('黑地 40');
  collector.lifeDeath('变化图验证：白棋征子不利，无法做活');
  assert.deepEqual(collector.list().map((e) => e.type), ['board', 'winrate', 'score', 'candidate', 'pv', 'ownership', 'life-and-death']);
  assert.equal(collector.size, 7);
});

test('get_current_board_state: board evidence is tied to the current move number', async () => {
  const game = Game.fromSgf(sgfOf(3));
  game.goToEnd();
  const engine = mkEngine();
  await engine.start();
  try {
    const tools = createGoCoachTools({ game, engine });
    const r = await tools.call('get_current_board_state', {});
    assert.ok(r.ok);
    const evidence = evidenceOf(r.data as Record<string, unknown>);
    assertEvidenceShape(evidence);
    const board = evidence.find((e) => e.type === 'board')!;
    assert.equal(board.sourceTurn, 3);
    assert.match(board.description, /第 3 手/);
  } finally {
    await engine.stop();
  }
});

test('analyze_position: evidence covers winrate/score/candidate/pv/ownership with correct sourceTurn', async () => {
  const game = Game.fromSgf(sgfOf(8));
  game.goToMove(5);
  const engine = mkEngine();
  await engine.start();
  try {
    const tools = createGoCoachTools({ game, engine });
    const r = await tools.call('analyze_position', { maxVisits: 20, includeOwnership: true });
    assert.ok(r.ok);
    const data = r.data as Record<string, unknown>;
    const evidence = evidenceOf(data);
    assertEvidenceShape(evidence);
    const types = new Set(evidence.map((e) => e.type));
    for (const expected of ['winrate', 'score', 'candidate', 'pv', 'ownership']) assert.ok(types.has(expected), `missing ${expected} evidence`);
    for (const item of evidence) assert.equal(item.sourceTurn, data.moveNumber);
    assert.match(evidence.find((e) => e.type === 'ownership')!.description, /领地估计/);
  } finally {
    await engine.stop();
  }
});

test('batch_review_game: each key move carries traceable evidence and no unverified life-and-death claim', async () => {
  const game = Game.fromSgf(sgfOf(24));
  const engine = mkEngine();
  await engine.start();
  try {
    const tools = createGoCoachTools({ game, engine });
    const r = await tools.call('batch_review_game', { quickVisits: 20, deepVisits: 200, keyMoves: 3 });
    assert.ok(r.ok);
    const keyMoves = (r.data as { keyMoves: Array<Record<string, unknown>> }).keyMoves;
    assert.ok(keyMoves.length > 0);
    for (const key of keyMoves) {
      const evidence = evidenceOf(key);
      assertEvidenceShape(evidence);
      for (const item of evidence) assert.equal(item.sourceTurn, key.moveNumber);
      const types = new Set(evidence.map((e) => e.type));
      assert.ok(types.has('winrate') && types.has('score'), 'winrate/score evidence required');
      assert.ok(types.has('candidate') && types.has('pv'), 'candidate/pv evidence required when candidates exist');
      assert.equal(types.has('life-and-death'), false, 'ownership flips must not be auto-labelled as verified life-and-death');
      assert.ok(key.shallow, 'shallow estimate is kept separately');
    }
  } finally {
    await engine.stop();
  }
});

test('apply_variation_branch: written variation is exposed as pv evidence', async () => {
  const game = Game.fromSgf(sgfOf(4));
  game.goToEnd();
  const engine = mkEngine();
  await engine.start();
  try {
    const tools = createGoCoachTools({ game, engine });
    const r = await tools.call('apply_variation_branch', { moves: ['C3', 'G7'] });
    assert.ok(r.ok);
    const evidence = evidenceOf(r.data as Record<string, unknown>);
    assertEvidenceShape(evidence);
    const pv = evidence.find((e) => e.type === 'pv')!;
    assert.equal(pv.sourceTurn, 4);
    assert.match(pv.description, /C3/);
  } finally {
    await engine.stop();
  }
});

class CandidateLessEngine implements AnalysisEngine {
  readonly state = 'ready' as const;
  analyze(): Promise<Evaluation> {
    return Promise.resolve({
      turn: 0, toPlay: 'B', visits: 10, winrate: 0.5, scoreLead: 0,
      candidates: [], isFinal: true, size: { w: 19, h: 19 },
      metadata: {
        perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction',
        rules: 'chinese', komi: 7.5, isFinal: true, visits: 10, analyzedAt: 0,
      },
    });
  }
  analyzeTurns(): Promise<Evaluation[]> { return Promise.reject(new Error('not used')); }
}

test('evidence is not fabricated when the engine returns no candidates', async () => {
  const game = Game.fromSgf('(;SZ[19];B[pd])');
  const tools = createGoCoachTools({ game, engine: new CandidateLessEngine() });
  const r = await tools.call('analyze_position', { includeOwnership: false });
  assert.ok(r.ok);
  const types = new Set(evidenceOf(r.data as Record<string, unknown>).map((e) => e.type));
  assert.ok(types.has('winrate') && types.has('score'));
  assert.equal(types.has('candidate'), false);
  assert.equal(types.has('pv'), false);
  assert.equal(types.has('ownership'), false);
});

test('SKILL.md: evidence constraints and the revised tone rule are present', () => {
  const text = readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8');
  assert.match(text, /证据约束/);
  assert.match(text, /life-and-death/);
  assert.match(text, /识别真实意图/);
  assert.match(text, /禁止为了维持气氛虚构合理性/);
  assert.match(text, /没有足够分析/);
});

test('get_current_board_state: unsupported SGF rules are reported, never silently mapped', async () => {
  const korean = Game.fromSgf('(;SZ[19]RU[Korean];B[pd])');
  const kr = await createGoCoachTools({ game: korean, engine: new CandidateLessEngine() })
    .call('get_current_board_state', {});
  assert.ok(kr.ok);
  const d = kr.data as Record<string, any>;
  assert.equal(d.rulesInfo.raw, 'Korean');
  assert.equal(d.rulesInfo.supported, false);
  assert.match(d.rulesInfo.error, /没有建立|拒绝|无法/);

  const chinese = Game.fromSgf('(;SZ[19]RU[Chinese];B[pd])');
  const cr = await createGoCoachTools({ game: chinese, engine: new CandidateLessEngine() })
    .call('get_current_board_state', {});
  assert.ok(cr.ok);
  const ok = cr.data as Record<string, any>;
  assert.equal(ok.rulesInfo.supported, true);
  assert.equal(ok.rulesInfo.kataGo, 'chinese');
});
