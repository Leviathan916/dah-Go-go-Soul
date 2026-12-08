import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Game } from '@gosoul/core';
import { createMemoryTransport } from '@gosoul/dsh-adapter';
import { createGoCoachTools } from '@gosoul/coach';
import { createGoRpcHost, GoRpcClient } from '../src/index';
import { GameLibrary } from '../src/library';
import { mkEngine } from '../../engine/test/helpers';

const SGF = '(;GM[1]SZ[19]KM[7.5]RU[Chinese]PB[甲]PW[乙];B[pd];W[dd];B[pq])';

test('rpc: library save/list/load/delete', async () => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'gosoul-library-rpc-'));
  const game = Game.create({ komi: 7.5, rules: 'chinese' });
  const engine = mkEngine();
  await engine.start();
  const coach = createGoCoachTools({ game, engine });
  const host = createGoRpcHost({ game, engine, coach, library: new GameLibrary({ dir }) });
  const client = new GoRpcClient(createMemoryTransport(host));
  try {
    const saved = await client.call<{ id: string; name: string; moveCount: number }>('librarySave', { name: '测试', sgf: SGF, source: 'review' });
    assert.equal(saved.name, '测试');
    const listed = await client.call<{ entries: Array<{ id: string }> }>('libraryList');
    assert.equal(listed.entries[0]!.id, saved.id);
    const renamed = await client.call<{ name: string }>('libraryRename', { id: saved.id, name: '新昵称' });
    assert.equal(renamed.name, '新昵称');
    const listedAfterRename = await client.call<{ entries: Array<{ name: string }> }>('libraryList');
    assert.equal(listedAfterRename.entries[0]!.name, '新昵称');
    const loaded = await client.call<{ sgf: string }>('libraryLoad', { id: saved.id });
    assert.equal(loaded.sgf, SGF);
    await client.call('libraryDelete', { id: saved.id });
    assert.equal((await client.call<{ entries: unknown[] }>('libraryList')).entries.length, 0);
  } finally { client.close(); host.close(); await engine.stop(); await fs.rm(dir, { recursive: true, force: true }); }
});
