import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DeployStateMachine, acquireResource, createManifestFromFile, detectPlatform, generateConfigs, gtpHandshake,
  installKataGo, readRegistry, validateManifest, type EngineManifest, type ModelManifest,
} from '../src/index';

const MOCK_ENGINE = fileURLToPath(new URL('../../engine/test/fixtures/mock-katago.mjs', import.meta.url));
const MOCK_GTP = fileURLToPath(new URL('./fixtures/mock-gtp.mjs', import.meta.url));

async function tmpdirPath(name: string): Promise<string> {
  return fs.mkdtemp(path.join(tmpdir(), `gosoul-deploy-${name}-`));
}

async function makeManifests(dir: string) {
  const source = path.join(dir, 'source');
  await fs.mkdir(source, { recursive: true });
  const engineFile = path.join(source, 'katago-mock');
  const modelFile = path.join(source, 'model.bin.gz');
  await fs.copyFile(MOCK_ENGINE, engineFile);
  await fs.writeFile(modelFile, Buffer.alloc(4096, 7));
  const platform = detectPlatform({ probeDir: dir });
  const engine = await createManifestFromFile({
    file: engineFile, id: 'katago', version: '1.18.2-mock', kind: 'engine',
    platform: { os: platform.os, arch: platform.arch, abi: platform.abi },
    backend: 'cpu', license: 'MPL-2.0', compatibility: 'verified',
    provenance: { project: 'KataGo', upstream: 'https://github.com/lightvector/KataGo', buildNotes: 'mock fixture' },
  });
  const model = await createManifestFromFile({
    file: modelFile, id: 'mock-model', version: '1', kind: 'model',
    license: 'test-only', compatibility: 'verified',
    provenance: { project: 'test', upstream: 'https://example.invalid/model' },
  });
  return { source, engineFile, modelFile, engine: engine as EngineManifest, model: model as ModelManifest };
}

test('platform: 识别 Android 内核 / proot 容器 / ABI，不冒充原生 Android', () => {
  const container = detectPlatform({ platform: 'linux', arch: 'arm64', kernelRelease: 'Linux 5.15 android13 aarch64', hasSystemBin: false, hasNvidia: false, hasOpenCl: false, totalMem: 8 * 1024 ** 3, freeMem: 1 * 1024 ** 3, cpuCount: 8, probeDir: tmpdir() });
  assert.equal(container.os, 'linux');
  assert.equal(container.arch, 'arm64');
  assert.equal(container.androidKernel, true);
  assert.equal(container.runtime, 'linux-container');
  assert.equal(container.abi, 'gnu');

  const native = detectPlatform({ platform: 'linux', arch: 'arm64', kernelRelease: 'Linux 5.15 android13', hasSystemBin: true, totalMem: 8 * 1024 ** 3, freeMem: 1, cpuCount: 8, probeDir: tmpdir() });
  assert.equal(native.runtime, 'native');
  assert.equal(native.abi, 'bionic');
});

test('manifest: 占位符、坏哈希、缺来源都被拒绝', () => {
  const base = {
    schemaVersion: 1, kind: 'engine', id: 'k', version: '1', filename: 'katago', size: 10,
    sha256: 'a'.repeat(64), source: { kind: 'https', url: 'https://example.com/k' }, license: 'MPL-2.0',
    provenance: { project: 'KataGo', upstream: 'https://github.com/lightvector/KataGo' },
    platform: { os: 'linux', arch: 'arm64' }, backend: 'cpu', compatibility: 'verified',
  };
  assert.deepEqual(validateManifest(base), []);
  assert.ok(validateManifest({ ...base, sha256: 'VERIFIED_SHA256' }).length > 0);
  assert.ok(validateManifest({ ...base, source: { kind: 'https', url: 'OFFICIAL_RELEASE_URL' } }).length > 0);
  assert.ok(validateManifest({ ...base, size: -1 }).length > 0);
  assert.ok(validateManifest({ ...base, compatibility: 'maybe' }).length > 0);
});

test('config: 相同输入生成逐字节相同配置', () => {
  const o = { installDir: '/tmp/x', executable: '/tmp/x/bin/katago', modelPath: '/tmp/x/models/m', backend: 'cpu', version: '1', threads: { analysis: 2, search: 2 }, maxVisits: 200 };
  assert.deepEqual(generateConfigs(o), generateConfigs(o));
  assert.match(generateConfigs(o).analysisCfg, /reportAnalysisWinratesAs = BLACK/);
  assert.match(generateConfigs(o).gtpCfg, /maxVisits = 200/);
});

test('state machine: 非法跳转被拒绝，正常链路可走通', () => {
  const m = new DeployStateMachine();
  assert.throws(() => m.transition('READY'));
  for (const s of ['DETECTING', 'CHECKING_COMPATIBILITY', 'RESOLVING_DEPENDENCIES', 'DOWNLOADING_ENGINE', 'DOWNLOADING_MODEL', 'VERIFYING', 'INSTALLING', 'CONFIGURING', 'STARTING', 'SELF_TESTING', 'READY'] as const) m.transition(s);
  assert.equal(m.state, 'READY');
});

test('installer: 端到端安装 mock 引擎、生成记录/注册表、重复安装复用', async () => {
  const dir = await tmpdirPath('e2e');
  const { engine, model } = await makeManifests(dir);
  const opts = {
    destDir: path.join(dir, 'runtime'), cacheDir: path.join(dir, 'cache'), registryPath: path.join(dir, 'engines.json'),
    engine, model, platform: detectPlatform({ probeDir: dir }), gtpSelfTest: false, maxVisits: 20,
  };
  const first = await installKataGo(opts);
  assert.equal(first.state, 'READY');
  assert.equal(first.reused, false);
  assert.ok(first.selfTest.ok);
  assert.ok(first.selfTest.candidates! > 0);
  assert.equal((await readRegistry(opts.registryPath)).engines.length, 1);
  for (const f of ['installation-manifest.json', 'environment-report.json', 'verification-report.json', 'engine-config.json', 'analysis.cfg', 'gtp.cfg', 'bin/katago-mock', 'models/model.bin.gz']) {
    await fs.access(path.join(first.instance.installDir, f));
  }
  const second = await installKataGo(opts);
  assert.equal(second.reused, true);
  assert.equal(second.instance.installDir, first.instance.installDir);
  await fs.rm(dir, { recursive: true, force: true });
});

test('installer: 校验失败时清理暂存，不覆盖已有可用引擎', async () => {
  const dir = await tmpdirPath('fail');
  const { engine, model } = await makeManifests(dir);
  const destDir = path.join(dir, 'runtime');
  const registryPath = path.join(dir, 'engines.json');
  const platform = detectPlatform({ probeDir: dir });
  await installKataGo({ destDir, cacheDir: path.join(dir, 'cache'), registryPath, engine, model, platform, gtpSelfTest: false, maxVisits: 20 });
  const before = await readRegistry(registryPath);
  const badModel = { ...model, sha256: '0'.repeat(64) };
  await assert.rejects(() => installKataGo({ destDir, cacheDir: path.join(dir, 'cache2'), registryPath, engine, model: badModel, platform, gtpSelfTest: false }), /校验失败|SHA-256/);
  const after = await readRegistry(registryPath);
  assert.deepEqual(after, before, '失败不得改动注册表');
  const entries = await fs.readdir(destDir);
  assert.equal(entries.some((e) => e.includes('.staging-')), false, '暂存目录必须清理');
  await fs.rm(dir, { recursive: true, force: true });
});

test('installer: 缓存命中可离线安装（源文件删除后仍可用）', async () => {
  const dir = await tmpdirPath('offline');
  const { source, engine, model } = await makeManifests(dir);
  const cacheDir = path.join(dir, 'cache');
  const platform = detectPlatform({ probeDir: dir });
  await installKataGo({ destDir: path.join(dir, 'r1'), cacheDir, registryPath: path.join(dir, 'e1.json'), engine, model, platform, gtpSelfTest: false, maxVisits: 20 });
  await fs.rm(source, { recursive: true, force: true });
  const offline = await installKataGo({ destDir: path.join(dir, 'r2'), cacheDir, registryPath: path.join(dir, 'e2.json'), engine, model, platform, offline: true, gtpSelfTest: false, maxVisits: 20 });
  assert.equal(offline.state, 'READY');
  assert.equal((await readRegistry(path.join(dir, 'e2.json'))).engines.length, 1);
  await fs.rm(dir, { recursive: true, force: true });
});

test('gtp: 对真实子进程完成 version / boardsize / clear_board 握手', async () => {
  const dir = await tmpdirPath('gtp');
  const exe = path.join(dir, 'mock-gtp');
  await fs.copyFile(MOCK_GTP, exe);
  await fs.chmod(exe, 0o755);
  const result = await gtpHandshake({ executable: exe, modelPath: 'ignored', timeoutMs: 5000 });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.version, '1.18.2');
  assert.ok(result.responses.some((r) => r.startsWith('boardsize')));
  await fs.rm(dir, { recursive: true, force: true });
});


test('download: 通过本地 HTTP 源下载并按 SHA-256 校验', async () => {
  const dir = await tmpdirPath('http');
  const payload = Buffer.from('gosoul-http-download-test');
  const { createHash } = await import('node:crypto');
  const sha = createHash('sha256').update(payload).digest('hex');
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-length': String(payload.length), 'content-type': 'application/octet-stream' });
    res.end(payload);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  try {
    const file = await acquireResource({ kind: 'http', url: `http://127.0.0.1:${port}/model.bin` }, {
      cacheDir: path.join(dir, 'cache'), filename: 'model.bin', size: payload.length, sha256: sha,
    });
    assert.deepEqual(await fs.readFile(file), payload);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(dir, { recursive: true, force: true });
  }
});
