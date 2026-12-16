import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DeployService } from '../src/deploy-service';

test('deploy service: reports NOT_INSTALLED and detects an active lock', async () => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'gosoul-deploy-'));
  const dest = path.join(dir, 'runtime');
  const registryPath = path.join(dir, 'engines.json');
  const svc = new DeployService({ sourceExecutable: path.join(dir, 'katago'), sourceModel: path.join(dir, 'model.bin.gz'), destDir: dest, cacheDir: path.join(dir, 'cache'), registryPath });
  try {
    assert.equal((await svc.status()).status, 'NOT_INSTALLED');
    await fs.mkdir(dest, { recursive: true });
    await fs.writeFile(path.join(dest, '.install.lock'), JSON.stringify({ taskId: 'task-1', startedAt: new Date().toISOString() }), 'utf8');
    const installing = await svc.status();
    assert.equal(installing.status, 'INSTALLING');
    assert.equal(installing.task_id, 'task-1');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
