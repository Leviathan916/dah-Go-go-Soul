import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveAnalysisStatus, type AnalysisStatusInput } from '../src/analysis-status';

const base: AnalysisStatusInput = { aiHidden: false, engineState: 'ready', autoAnalyze: true, requestInFlight: false, validity: 'none' };
const S = (over: Partial<AnalysisStatusInput>) => deriveAnalysisStatus({ ...base, ...over });

const rows: [string, Partial<AnalysisStatusInput>, string, { show?: boolean; dim?: boolean; canRequest?: boolean }][] = [
  ['hidden mode wins over everything', { aiHidden: true, validity: 'fresh', lastError: { message: 'x' } }, 'hidden', { show: false, canRequest: false }],
  ['failed, no data', { lastError: { code: 'QUERY_ERROR', message: 'boom' } }, 'failed', { show: false }],
  ['failed but old data exists: keep it dimmed', { lastError: { message: 'boom' }, validity: 'stale-revision' }, 'failed', { show: true, dim: true }],
  ['cancelled/superseded is not a failure', { lastError: { code: 'SUPERSEDED', message: 's' } }, 'none', {}],
  ['engine stopped, nothing to show', { engineState: 'stopped' }, 'unavailable', { canRequest: false }],
  ['engine failed shows the host error', { engineState: 'failed', engineError: 'model missing' }, 'unavailable', { canRequest: false }],
  ['engine restarting but a result exists: still show it', { engineState: 'restarting', validity: 'fresh', isFinal: true, visits: 200 }, 'final', { show: true }],
  ['stale after komi change', { validity: 'stale-revision' }, 'stale', { show: true, dim: true, canRequest: true }],
  ['analyzing with no data', { requestInFlight: true }, 'analyzing', { show: false }],
  ['partial result', { validity: 'fresh', isFinal: false, visits: 80 }, 'partial', { show: true }],
  ['final result', { validity: 'fresh', isFinal: true, visits: 202 }, 'final', { show: true }],
  ['untrusted game, nothing yet', { trusted: false }, 'untrusted', { canRequest: true }],
  ['nothing yet, auto analysis on', {}, 'none', {}],
  ['nothing yet, auto analysis off', { autoAnalyze: false }, 'none', {}],
];
for (const [name, input, status, expect] of rows) {
  test(`status: ${name}`, () => {
    const v = S(input);
    assert.equal(v.status, status);
    assert.ok(v.message.length > 0, 'always explains itself');
    if (expect.show !== undefined) assert.equal(v.showCandidates, expect.show);
    if (expect.dim !== undefined) assert.equal(v.dim, expect.dim);
    if (expect.canRequest !== undefined) assert.equal(v.canRequest, expect.canRequest);
  });
}

test('messages carry the useful details', () => {
  assert.match(S({ engineState: 'failed', engineError: 'model missing' }).message, /model missing/);
  assert.match(S({ validity: 'fresh', isFinal: true, visits: 202 }).message, /202/);
  assert.match(S({ autoAnalyze: false }).message, /分析当前/);
  assert.match(S({ lastError: { message: 'boom' } }).message, /boom/);
});
