import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Game } from '@gosoul/core';
import { createGoCoachTools } from '@gosoul/coach';
import { createGoRpcHost } from '../src/index';
import { GameLibrary } from '../src/library';
import { mkEngine } from '../../engine/test/helpers';

const INITIAL = '(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[pd];W[dd])';
const NEXT = '(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[aa])';
const THIRD = '(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[bb])';

// Real host/library and temporary disk; hold only one save at an explicit gate.
async function scenario(kind: string) {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'gosoul-save-version-'));
  const game = Game.fromSgf(INITIAL);
  const engine = mkEngine();
  const library = new GameLibrary({ dir });
  const realSave = library.save.bind(library);
  let release!: () => void;
  let entered!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { entered = resolve; });
  library.save = async payload => {
    if (payload.name === 'held') {
      entered();
      await gate;
      if (kind === 'failed-write') throw new Error('injected save failure');
    }
    return realSave(payload);
  };
  const host = createGoRpcHost({ game, engine, coach: createGoCoachTools({ game, engine }), library, autoAnalyze: false });
  let seq = 0;
  const send = (type: string, payload?: unknown) => host.handle({ requestId: `save-version-${++seq}`, type, payload });
  const call = async <T>(type: string, payload?: unknown): Promise<T> => {
    const response = await send(type, payload);
    assert.ok(response.ok, JSON.stringify(response.error));
    return response.payload as T;
  };
  const edit = (name: string) => call('setName', { nodeId: game.getSnapshot().currentId, name });
  const exportSgf = async () => (await call<{ sgf: string }>('exportSgf')).sgf;
  const save = (sgf: string, name: string) => send('librarySave', { name, sgf, source: 'study' });
  const checkSaved = async (response: Awaited<ReturnType<typeof save>>, sgf: string) => {
    assert.ok(response.ok, JSON.stringify(response.error));
    assert.equal((await library.load((response.payload as { id: string }).id)).sgf, sgf);
  };
  let pending: ReturnType<typeof save> | undefined;
  try {
    // All cases begin with a genuinely dirty document, including normal save.
    await edit('dirty-before-export');
    const exported = await exportSgf();
    if (kind === 'before-save') await edit('after-export');
    if (kind === 'unrelated-sgf') {
      await checkSaved(await save(NEXT, 'unrelated'), NEXT);
    } else {
      pending = save(exported, 'held');
      await started;
      if (kind === 'during-save' || kind === 'old-completes-last' || kind === 'edit-after-new-save') {
        await edit('while-saving');
      }
      if (kind === 'cross-document' || kind === 'same-content-new-document') {
        await call('loadSgf', { sgf: kind === 'cross-document' ? NEXT : exported });
        await edit('new-document-edit');
      }
      if (kind === 'old-completes-last' || kind === 'edit-after-new-save') {
        const latest = await exportSgf();
        await checkSaved(await save(latest, 'newer'), latest);
        if (kind === 'edit-after-new-save') await edit('after-newer-save');
      }
      release();
      const response = await pending;
      if (kind === 'failed-write') {
        assert.equal(response.ok, false);
        assert.equal(response.error?.code, 'LIBRARY_ERROR');
        assert.deepEqual(await library.list(), []);
      } else await checkSaved(response, exported);
    }
    // Remove any old-document backup so the assertion specifically checks the
    // next replacement, not the first replacement of cross-document scenarios.
    const backupPath = path.join(dir, '_autosave', 'last-replaced.sgf');
    await fs.rm(backupPath, { force: true });
    const latest = game.toSgf();
    await call('loadSgf', { sgf: THIRD });
    const backup = await fs.readFile(backupPath, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    const expected = kind === 'normal-dirty' || kind === 'old-completes-last' ? null : latest;
    assert.equal(backup, expected, 'replacement must preserve the actual unsaved SGF, without reverting a newer save marker');
  } finally {
    release();
    await pending?.catch(() => {});
    host.close();
    await engine.stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
}

for (const kind of ['normal-dirty', 'before-save', 'during-save', 'cross-document',
  'same-content-new-document', 'unrelated-sgf', 'failed-write', 'old-completes-last',
  'edit-after-new-save']) {
  test(`library save version: ${kind}`, { timeout: 10000 }, () => scenario(kind));
}
