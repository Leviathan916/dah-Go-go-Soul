import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createManifestFromFile,
  installTsumegoPack,
  listInstalledTsumegoPacks,
  validateManifest,
  type TsumegoPackManifest,
} from '../src/index';

test('tsumego-pack manifest validation and local one-click install', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'gosoul-tsumego-deploy-'));
  try {
    const packFile = path.join(tmp, 'makago-sample.sgf');
    await fs.writeFile(packFile, '(;GM[1]FF[4]SZ[19]GN[Sample]RK[10k]PL[B]AB[aa]AW[ba](;B[ab]C[RIGHT]))\n', 'utf8');

    const manifest = await createManifestFromFile({
      file: packFile,
      id: 'makago-starter',
      version: '1.0.0',
      kind: 'tsumego-pack',
      license: 'MIT',
      provenance: { project: 'MakaGO', upstream: 'https://github.com/example/makago' },
      problemCount: 26000,
      rankRange: ['30k', '9d'],
      format: 'makago-sgf',
    }) as TsumegoPackManifest;

    assert.deepEqual(validateManifest(manifest), []);

    const destDir = path.join(tmp, 'dest');
    const first = await installTsumegoPack({ destDir, pack: manifest });
    assert.equal(first.reused, false);
    assert.equal(first.instance.problemCount, 26000);

    // 幂等复用
    const second = await installTsumegoPack({ destDir, pack: manifest });
    assert.equal(second.reused, true);

    const installed = await listInstalledTsumegoPacks(destDir);
    assert.equal(installed.length, 1);
    assert.equal(installed[0]!.id, 'makago-starter');
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
