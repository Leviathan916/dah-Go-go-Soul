#!/usr/bin/env node
/** GoSoul Runtime Installer CLI：可被 UI/脚本调用的确定性命令。 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { installKataGo, runSelfTest } from './installer';
import { createManifestFromFile, loadManifest } from './manifest';
import { detectPlatform, defaultCacheDir, probeBinaryVersion } from './platform';
import { readRegistry, removeEngine } from './registry';
import { verifyFile } from './checksum';
import type { InstallationRecord, PlatformInfo } from './types';

function out(value: unknown): void { console.log(JSON.stringify(value, null, 2)); }
function human(line: string): void { console.log(line); }

async function main(): Promise<void> {
  const command = process.argv[2];
  const { values } = parseArgs({
    args: process.argv.slice(3),
    options: {
      json: { type: 'boolean', default: false },
      file: { type: 'string' }, out: { type: 'string' }, id: { type: 'string' }, version: { type: 'string' },
      os: { type: 'string' }, arch: { type: 'string' }, abi: { type: 'string' }, backend: { type: 'string' },
      license: { type: 'string' }, upstream: { type: 'string' }, project: { type: 'string' },
      compatibility: { type: 'string' }, kind: { type: 'string' },
      engine: { type: 'string' }, model: { type: 'string' }, dest: { type: 'string' }, cache: { type: 'string' },
      offline: { type: 'boolean', default: false }, 'allow-unverified': { type: 'boolean', default: false },
      'no-gtp': { type: 'boolean', default: false }, threads: { type: 'string' }, visits: { type: 'string' },
      'install-dir': { type: 'string' }, 'registry': { type: 'string' },
    },
    allowPositionals: false,
  });

  if (!command || command === 'help' || command === '--help') {
    human(`GoSoul Runtime Installer

用法：
  detect [--json]
  manifest-engine --file <katago> --version <v> [--os linux --arch arm64 --abi gnu --backend cpu] --out <json>
  manifest-model  --file <model.bin.gz> --id <id> --version <v> --out <json>
  install --engine <engine.json> --model <model.json> --dest <dir> [--cache <dir>] [--offline] [--allow-unverified] [--no-gtp] [--json]
  status --install-dir <dir> [--json]
  verify --install-dir <dir> [--json]
  selftest --install-dir <dir> [--json]
  profile-config --install-dir <dir>
  list [--json]
  uninstall --install-dir <dir>
`);
    return;
  }

  if (command === 'detect') {
    const platform = detectPlatform({ probeDir: values.dest ?? process.cwd() });
    if (values.json) out(platform); else human(formatPlatform(platform));
    return;
  }

  if (command === 'manifest-engine' || command === 'manifest-model') {
    const file = required(values.file, '--file');
    const version = required(values.version, '--version');
    const kind = command === 'manifest-engine' ? 'engine' : 'model';
    const manifest = await createManifestFromFile({
      file, version, kind,
      ...(values.id ? { id: values.id } : {}),
      ...(kind === 'engine' ? {
        platform: { os: values.os ?? 'linux', arch: values.arch ?? 'arm64', ...(values.abi ? { abi: values.abi } : {}) },
        backend: values.backend ?? 'cpu',
      } : {}),
      license: values.license ?? 'MPL-2.0',
      compatibility: (values.compatibility as 'verified' | 'unverified' | 'planned' | undefined) ?? 'verified',
      provenance: {
        project: values.project ?? 'KataGo',
        upstream: values.upstream ?? 'https://github.com/lightvector/KataGo',
        acquiredAt: new Date().toISOString(),
      },
    });
    const target = required(values.out, '--out');
    await fs.writeFile(target, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    human(`Manifest 已写入 ${target}`);
    human(`sha256=${manifest.sha256} size=${manifest.size}`);
    return;
  }

  if (command === 'install') {
    const engine = await loadManifest(required(values.engine, '--engine'));
    const model = await loadManifest(required(values.model, '--model'));
    if (engine.kind !== 'engine' || model.kind !== 'model') throw new Error('engine/model Manifest 类型不符');
    const result = await installKataGo({
      destDir: required(values.dest, '--dest'),
      engine, model,
      ...(values.cache ? { cacheDir: values.cache } : {}),
      ...(values.registry ? { registryPath: values.registry } : {}),
      offline: values.offline,
      allowUnverified: values['allow-unverified'],
      gtpSelfTest: !values['no-gtp'],
      ...(values.threads ? { threads: parseThreads(values.threads) } : {}),
      ...(values.visits ? { maxVisits: Number(values.visits) } : {}),
      onProgress: values.json ? undefined : (event) => human(`[${event.state}] ${event.message}`),
    });
    if (values.json) out(result);
    else {
      human(`\n✅ 安装完成：${result.instance.installDir}`);
      human(`   引擎：${result.instance.executable}`);
      human(`   模型：${result.instance.modelPath}`);
      human(`   自检：${result.selfTest.engineVersion ?? '?'} / 候选 ${result.selfTest.candidates ?? 0} / GTP ${result.selfTest.gtpVersion ?? '未测'}`);
      human(`   复用：${result.reused ? '是' : '否'}，用时 ${result.durationMs}ms`);
    }
    return;
  }

  if (command === 'status' || command === 'verify') {
    const dir = required(values['install-dir'], '--install-dir');
    const record = JSON.parse(await fs.readFile(path.join(dir, 'installation-manifest.json'), 'utf8')) as InstallationRecord;
    const checks = [];
    for (const file of record.files) {
      const result = await verifyFile(path.join(dir, file.path), file.sha256, file.size);
      checks.push({ path: file.path, ok: result.ok, ...(result.error ? { error: result.error } : {}) });
    }
    const verification = command === 'verify' ? JSON.parse(await fs.readFile(path.join(dir, 'verification-report.json'), 'utf8').catch(() => 'null')) : null;
    out({ installDir: dir, installedAt: record.installedAt, engine: `${record.engine.id}@${record.engine.version}`, model: record.model.id, files: checks, ...(verification ? { verification } : {}) });
    return;
  }

  if (command === 'selftest') {
    const dir = required(values['install-dir'], '--install-dir');
    const config = JSON.parse(await fs.readFile(path.join(dir, 'engine-config.json'), 'utf8')) as { executable: string; modelPath: string; analysisConfig: string; gtpConfig: string; maxVisits?: number };
    const result = await runSelfTest({
      executable: config.executable, modelPath: config.modelPath, analysisCfg: config.analysisConfig, gtpCfg: config.gtpConfig,
      maxVisits: Math.min(config.maxVisits ?? 64, 64), gtp: !values['no-gtp'],
    });
    out(result);
    if (!result.ok) process.exitCode = 1;
    return;
  }

  if (command === 'profile-config') {
    const dir = required(values['install-dir'], '--install-dir');
    const config = JSON.parse(await fs.readFile(path.join(dir, 'engine-config.json'), 'utf8')) as { executable: string; modelPath: string; analysisConfig: string };
    human(`# 把下面这段加到 DSH profile 的 cordis.patch.yml（路径已指向本次安装）：`);
    human(`- id: gosoul-suite`);
    human(`  config:`);
    human(`    katago:`);
    human(`      executable: ${config.executable}`);
    human(`      modelPath: ${config.modelPath}`);
    human(`      configPath: ${config.analysisConfig}`);
    human(`      reportAs: BLACK`);
    return;
  }

  if (command === 'list') {
    const registry = await readRegistry(values.registry);
    if (values.json) out(registry);
    else if (!registry.engines.length) human('（注册表为空）');
    else for (const e of registry.engines) human(`${e.id}  ${e.engineVersion}  ${e.installDir}`);
    return;
  }

  if (command === 'uninstall') {
    const dir = required(values['install-dir'], '--install-dir');
    const registry = await readRegistry(values.registry);
    const instance = registry.engines.find((e) => e.installDir === path.resolve(dir));
    if (!instance) throw new Error(`注册表里没有 ${dir}`);
    const inside = path.resolve(instance.installDir).startsWith(path.resolve(path.dirname(instance.installDir)));
    if (!inside) throw new Error('拒绝删除注册表之外的路径');
    await fs.rm(instance.installDir, { recursive: true, force: true });
    await removeEngine(instance.installDir, values.registry);
    human(`已卸载 ${instance.id}（${instance.installDir}）`);
    return;
  }

  throw new Error(`未知命令：${command}`);
}

function required(value: string | undefined, name: string): string {
  if (!value) throw new Error(`缺少参数 ${name}`);
  return value;
}
function parseThreads(text: string): { analysis?: number; search?: number } {
  const [analysis, search] = text.split('/').map(Number);
  return { ...(Number.isInteger(analysis) ? { analysis } : {}), ...(Number.isInteger(search) ? { search } : {}) };
}
function formatPlatform(p: PlatformInfo): string {
  return `平台：${p.os}/${p.arch} · ${p.runtime} · ABI ${p.abi} · 后端 ${p.backend} · 内核 ${p.androidKernel ? 'Android' : '非 Android'} · 内存 ${p.totalMemMB}MB · 磁盘可用 ${p.freeDiskMB ?? '?'}MB`;
}

main().catch((error: unknown) => {
  console.error(`\n❌ ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
