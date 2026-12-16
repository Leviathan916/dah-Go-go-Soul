import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GameLibrary, LibraryError } from '../src/library';

const SGF = '(;GM[1]SZ[19]KM[7.5]RU[Chinese]PB[甲]PW[乙];B[pd];W[dd];B[pq])';

test('library: save/list/load/delete with validation', async () => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'gosoul-library-'));
  const lib = new GameLibrary({ dir });
  try {
    const entry = await lib.save({ name: '  测试棋谱\u0000 ', sgf: SGF, source: 'study', cursorNodeId: 'n3' });
    assert.equal(entry.name, '测试棋谱');
    assert.equal(entry.cursorNodeId, 'n3');
    assert.equal(entry.moveCount, 3);
    assert.equal(entry.source, 'study');
    const list = await lib.list();
    assert.equal(list.length, 1);
    const loaded = await lib.load(entry.id);
    assert.equal(loaded.sgf, SGF);
    await lib.delete(entry.id);
    assert.equal((await lib.list()).length, 0);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('library: rejects invalid SGF, oversized input, path traversal', async () => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'gosoul-library-'));
  const lib = new GameLibrary({ dir });
  try {
    await assert.rejects(lib.save({ sgf: 'not-sgf' }), (e: unknown) => e instanceof LibraryError && e.code === 'INVALID_SGF');
    await assert.rejects(lib.save({ sgf: 'x'.repeat(5 * 1024 * 1024 + 1) }), (e: unknown) => e instanceof LibraryError && e.code === 'TOO_LARGE');
    await assert.rejects(lib.load('../etc/passwd'), (e: unknown) => e instanceof LibraryError && e.code === 'INVALID_ID');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
