import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EvaluationValidationError,
  validateEvaluation,
  type Evaluation,
} from '../src/index';

const size19 = { w: 19, h: 19 };

function base(over: Partial<Evaluation> = {}): Evaluation {
  const evaluation: Evaluation = {
    turn: 2,
    toPlay: 'W',
    visits: 120,
    winrate: 0.42,
    scoreLead: -1.5,
    candidates: [
      {
        move: { x: 3, y: 15 }, gtp: 'D4', order: 0, visits: 80, winrate: 0.45, scoreLead: -1.0, prior: 0.2,
        pv: [{ x: 3, y: 15 }, null],
      },
    ],
    ownership: Array.from({ length: 361 }, (_, i) => (i % 2 === 0 ? 0.2 : -0.2)),
    isFinal: true,
    size: size19,
    metadata: {
      perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction',
      rules: 'chinese', komi: 7.5, isFinal: true, visits: 120, analyzedAt: 1_700_000_000_000,
    },
  };
  return { ...evaluation, ...over };
}

function rejects(ev: unknown, path: string, options: Parameters<typeof validateEvaluation>[1] = {}): void {
  assert.throws(
    () => validateEvaluation(ev, options),
    (error: unknown) => {
      assert.ok(error instanceof EvaluationValidationError, `expected EvaluationValidationError, got ${String(error)}`);
      assert.equal(error.path, path);
      assert.ok(error.message.includes(path), `message should mention ${path}: ${error.message}`);
      return true;
    },
  );
}

test('validateEvaluation: accepts a well-formed black-perspective evaluation', () => {
  const value = base();
  const result = validateEvaluation(value);
  assert.deepEqual(result, value);
});

test('validateEvaluation: rejects non-finite winrate / scoreLead', () => {
  rejects(base({ winrate: Number.NaN }), 'winrate');
  rejects(base({ winrate: Number.POSITIVE_INFINITY }), 'winrate');
  rejects(base({ scoreLead: Number.NaN }), 'scoreLead');
  rejects(base({ scoreLead: Number.NEGATIVE_INFINITY }), 'scoreLead');
});

test('validateEvaluation: winrate must be within 0..1', () => {
  rejects(base({ winrate: -0.01 }), 'winrate');
  rejects(base({ winrate: 1.01 }), 'winrate');
});

test('validateEvaluation: visits must be a non-negative integer', () => {
  rejects(base({ visits: -1 }), 'visits');
  rejects(base({ visits: 2.5 }), 'visits');
  rejects(base({ visits: Number.NaN }), 'visits');
});

test('validateEvaluation: ownership length and range', () => {
  rejects(base({ ownership: [0.1, 0.2] }), 'ownership');
  rejects(base({ ownership: Array.from({ length: 361 }, () => 2) }), 'ownership[0]');
  rejects(base({ ownership: Array.from({ length: 361 }, () => Number.NaN) }), 'ownership[0]');
});

test('validateEvaluation: board size must match when expected size is given', () => {
  const value = base();
  assert.throws(
    () => validateEvaluation(value, { boardSize: { w: 9, h: 9 } }),
    (error: unknown) => error instanceof EvaluationValidationError && error.path === 'size',
  );
});

test('validateEvaluation: metadata perspective is fixed to BLACK', () => {
  const wrong = base();
  wrong.metadata = { ...wrong.metadata, perspective: 'WHITE' as unknown as 'BLACK' };
  rejects(wrong, 'metadata.perspective');
});

test('validateEvaluation: metadata must stay consistent with the evaluation body', () => {
  const isFinalMismatch = base();
  isFinalMismatch.metadata = { ...isFinalMismatch.metadata, isFinal: false };
  rejects(isFinalMismatch, 'metadata.isFinal');

  const visitsMismatch = base();
  visitsMismatch.metadata = { ...visitsMismatch.metadata, visits: 999 };
  rejects(visitsMismatch, 'metadata.visits');

  const badUnit = base();
  badUnit.metadata = { ...badUnit.metadata, winrateUnit: 'percent' as unknown as 'fraction' };
  rejects(badUnit, 'metadata.winrateUnit');

  const emptyRules = base();
  emptyRules.metadata = { ...emptyRules.metadata, rules: '' };
  rejects(emptyRules, 'metadata.rules');
});

test('validateEvaluation: candidate and PV coordinates must be inside the board', () => {
  const badMove = base();
  badMove.candidates = [{ ...badMove.candidates[0]!, move: { x: 19, y: 3 } }];
  rejects(badMove, 'candidates[0].move');

  const badPv = base();
  badPv.candidates = [{ ...badPv.candidates[0]!, pv: [{ x: 3, y: 15 }, { x: 0, y: 19 }] }];
  rejects(badPv, 'candidates[0].pv[1]');

  const emptyPv = base();
  emptyPv.candidates = [{ ...emptyPv.candidates[0]!, pv: [] }];
  rejects(emptyPv, 'candidates[0].pv');
});

test('validateEvaluation: rejects malformed payloads instead of guessing', () => {
  rejects(null, 'evaluation');
  rejects([], 'evaluation');
  rejects({}, 'size');
  rejects(base({ toPlay: 'X' as unknown as 'B' }), 'toPlay');
  rejects(base({ isFinal: 'yes' as unknown as boolean }), 'isFinal');
  rejects(base({ candidates: 'nope' as unknown as Evaluation['candidates'] }), 'candidates');
  rejects(base({ metadata: undefined as unknown as Evaluation['metadata'] }), 'metadata');
});
