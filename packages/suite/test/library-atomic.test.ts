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

const SGF = '(;GM[1]SZ[19]KM[7.5]RU[Chinese]PB[甲]PW[乙](;B[pd];W[dd];B[pp](;W[dp])(;W[qq])))';

test('atomic libraryOpen: replaces the game from the entry and advances docEpoch', async () => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'gosoul-open-'));
  const game = Game.create({ komi: 7.5, rules: 'chinese' });
  const engine = mkEngine();
  await engine.start();
  const coach = createGoCoachTools({ game, engine });
  const host = createGoRpcHost({ game, engine, coach, library: new GameLibrary({ dir }) });
  const client = new GoRpcClient(createMemoryTransport(host));
  try {
    const saved = await client.call<{ id: string }>('librarySave', { name: 'atomic', sgf: SGF, source: 'review' });
    game.play({ x: 0, y: 0 }); // dirty the current game before replacing it
    const first = await client.call<{ snapshot: { moveNumber: number }; stamp: { bootId: string; docEpoch: number; rev: number }; sgfHash: string; entry: { id: string } }>('libraryOpen', { id: saved.id });
    assert.equal(first.entry.id, saved.id);
    assert.equal(first.snapshot.moveNumber, 0);
    assert.equal(first.sgfHash.length, 64);
    assert.ok(first.stamp.docEpoch >= 1);
    const second = await client.call<typeof first>('libraryOpen', { id: saved.id });
    assert.ok(second.stamp.docEpoch > first.stamp.docEpoch);
    const sync = await client.call<{ snapshot: { moveNumber: number } }>('sync', { sinceSeq: 0 });
    assert.equal(sync.snapshot.moveNumber, 0);
    const autosave = await fs.readFile(path.join(dir, '_autosave', 'last-replaced.sgf'), 'utf8').catch(() => '');
    assert.match(autosave, /B\[aa\]/, 'dirty old game is written to the autosave slot');
  } finally { client.close(); host.close(); await engine.stop(); await fs.rm(dir, { recursive: true, force: true }); }
});
