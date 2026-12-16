import { promises as fs } from 'node:fs';
import path from 'node:path';
import { KataGoEngine } from '@gosoul/engine';
import { sha256File, verifyFile } from './checksum';
import { generateConfigs } from './config';
import { acquireResource } from './download';
import { gtpHandshake } from './gtp';
import { detectPlatform, defaultCacheDir } from './platform';
import { enginePlatformCompatible } from './manifest';
import { appendLog, writeJsonAtomic, writeRecords } from './records';
import { defaultRegistryPath, upsertEngine } from './registry';
import { DeployStateMachine } from './state';
import type {
  DeployState, EngineInstance, InstallOptions, InstallResult, InstallationRecord, SelfTestResult,
} from './types';

const INSTALLER_VERSION = '0.7.0-rc.1';
const MIN_FREE_MB = 64;

function sanitize(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'resource';
}

function instanceId(options: InstallOptions): string {
  return sanitize(`${options.engine.id}-${options.engine.version}-${options.engine.backend}-${options.model.id}`);
}

async function readInstance(installDir: string, registryPath: string): Promise<EngineInstance | undefined> {
  try {
    const all = await (await import('./registry')).readRegistry(registryPath);
    return all.engines.find((e) => e.installDir === installDir);
  } catch { return undefined; }
}

async function reuseIfValid(installDir: string, registryPath: string, engineSha: string, modelSha: string): Promise<InstallResult | undefined> {
  try {
    const record = JSON.parse(await fs.readFile(path.join(installDir, 'installation-manifest.json'), 'utf8')) as InstallationRecord;
    if (record.engine?.sha256 !== engineSha || record.model?.sha256 !== modelSha) return undefined;
    for (const file of record.files) {
      const result = await verifyFile(path.join(installDir, file.path), file.sha256, file.size);
      if (!result.ok) return undefined;
    }
    const instance = await readInstance(installDir, registryPath);
    if (!instance) return undefined;
    const verification = JSON.parse(await fs.readFile(path.join(installDir, 'verification-report.json'), 'utf8').catch(() => '{"selfTest":{"ok":true,"durationMs":0}}')) as { selfTest?: InstallResult['selfTest'] };
    return {
      instance,
      state: 'READY',
      reused: true,
      selfTest: verification.selfTest ?? { ok: true, durationMs: 0 },
      records: ['installation-manifest.json', 'environment-report.json', 'verification-report.json', 'engine-config.json', 'registry-entry.json'],
      durationMs: 0,
    };
  } catch { return undefined; }
}

async function checkCancelled(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new Error('安装已取消');
}

/** 一键安装：检测 → 兼容性 → 取资源 → 校验 → 安装 → 配置 → 启动 → 自检 → 注册。 */
export async function installKataGo(options: InstallOptions): Promise<InstallResult> {
  const started = Date.now();
  const machine = new DeployStateMachine();
  const destDir = path.resolve(options.destDir);
  const cacheDir = path.resolve(options.cacheDir ?? defaultCacheDir());
  const registryPath = path.resolve(options.registryPath ?? defaultRegistryPath());
  const logFile = path.join(destDir, 'install.log');
  const progress = (state: DeployState, message: string, percent?: number): void => {
    options.onProgress?.({ state, message, ...(percent !== undefined ? { percent } : {}) });
    void appendLog(logFile, `[${state}] ${message}`).catch(() => {});
  };
  const move = (next: DeployState, message: string, percent?: number): void => {
    machine.transition(next);
    progress(next, message, percent);
    options.log?.(`[${stateLabel(next)}] ${message}`);
  };

  const finalId = instanceId(options);
  const installDir = path.join(destDir, finalId);
  await fs.mkdir(destDir, { recursive: true });
  await appendLog(logFile, `installer ${INSTALLER_VERSION} start engine=${options.engine.id}@${options.engine.version} model=${options.model.id}`);

  // 已安装且校验通过：幂等返回，不重装
  const reuse = await reuseIfValid(installDir, registryPath, options.engine.sha256, options.model.sha256);
  if (reuse) {
    progress('READY', `已安装且校验通过，复用 ${installDir}`);
    options.log?.(`复用已安装引擎：${installDir}`);
    return reuse;
  }

  let staging: string | undefined;
  try {
    move('DETECTING', '检测平台与硬件');
    const platform = options.platform ?? detectPlatform({ probeDir: destDir });
    await checkCancelled(options.signal);

    move('CHECKING_COMPATIBILITY', `检查 ${options.engine.id}@${options.engine.version} 与 ${platform.os}/${platform.arch}/${platform.backend} 的兼容性`);
    const compatible = enginePlatformCompatible(options.engine, platform);
    if (!compatible.ok) throw new Error(compatible.reason);
    if (options.engine.compatibility !== 'verified' && options.allowUnverified !== true) {
      throw new Error(`引擎 Manifest 标记为 ${options.engine.compatibility}；如确认风险，传 --allow-unverified`);
    }
    if (options.model.compatibility !== 'verified' && options.allowUnverified !== true) {
      throw new Error(`模型 Manifest 标记为 ${options.model.compatibility}；如确认风险，传 --allow-unverified`);
    }

    move('RESOLVING_DEPENDENCIES', '检查磁盘空间与缓存目录');
    const needMB = Math.ceil((options.engine.size + options.model.size) * 2 / 1024 / 1024) + MIN_FREE_MB;
    if (platform.freeDiskMB !== undefined && platform.freeDiskMB < needMB) {
      throw new Error(`磁盘空间不足：需要约 ${needMB}MB，可用 ${platform.freeDiskMB}MB`);
    }
    await fs.mkdir(cacheDir, { recursive: true });

    move('DOWNLOADING_ENGINE', `获取引擎 ${options.engine.filename}`);
    const engineFile = await acquireResource(options.engine.source, {
      cacheDir, filename: options.engine.filename, size: options.engine.size, sha256: options.engine.sha256,
      offline: options.offline, signal: options.signal, onProgress: (r, t) => progress('DOWNLOADING_ENGINE', `引擎下载 ${r}/${t}`, t ? Math.round(r / t * 100) : undefined),
    });
    await checkCancelled(options.signal);

    move('DOWNLOADING_MODEL', `获取模型 ${options.model.filename}`);
    const modelFile = await acquireResource(options.model.source, {
      cacheDir, filename: options.model.filename, size: options.model.size, sha256: options.model.sha256,
      offline: options.offline, signal: options.signal, onProgress: (r, t) => progress('DOWNLOADING_MODEL', `模型下载 ${r}/${t}`, t ? Math.round(r / t * 100) : undefined),
    });
    await checkCancelled(options.signal);

    move('VERIFYING', '校验缓存文件 SHA-256 与大小');
    for (const [file, expected] of [[engineFile, options.engine], [modelFile, options.model]] as const) {
      const result = await verifyFile(file, expected.sha256, expected.size);
      if (!result.ok) throw new Error(result.error);
    }

    move('INSTALLING', `安装到 ${installDir}`);
    staging = `${installDir}.staging-${process.pid}-${Date.now()}`;
    await fs.rm(staging, { recursive: true, force: true });
    await fs.mkdir(path.join(staging, 'bin'), { recursive: true });
    await fs.mkdir(path.join(staging, 'models'), { recursive: true });
    await fs.mkdir(path.join(staging, 'logs'), { recursive: true });
    const executable = path.join(staging, 'bin', sanitize(options.engine.filename));
    const modelPath = path.join(staging, 'models', sanitize(options.model.filename));
    await fs.copyFile(engineFile, executable);
    await fs.chmod(executable, 0o755);
    await fs.copyFile(modelFile, modelPath);

    move('CONFIGURING', '生成 analysis.cfg / gtp.cfg / engine-config.json');
    const cfg = generateConfigs({
      installDir: staging, executable, modelPath, backend: options.engine.backend, version: options.engine.version,
      ...(options.threads ? { threads: options.threads } : {}),
      ...(options.maxVisits !== undefined ? { maxVisits: options.maxVisits } : {}),
    });
    const analysisCfg = path.join(staging, 'analysis.cfg');
    const gtpCfg = path.join(staging, 'gtp.cfg');
    await fs.writeFile(analysisCfg, cfg.analysisCfg, 'utf8');
    await fs.writeFile(gtpCfg, cfg.gtpCfg, 'utf8');

    move('STARTING', '启动引擎做自检');
    const selfTest = await runSelfTest({ executable, modelPath, analysisCfg, gtpCfg, maxVisits: Math.min(options.maxVisits ?? 200, 64), gtp: options.gtpSelfTest !== false });
    if (!selfTest.ok) throw new Error(`引擎自检失败：${selfTest.error ?? '未知错误'}`);

    move('SELF_TESTING', `自检通过：引擎 ${selfTest.engineVersion ?? '?'}，候选 ${selfTest.candidates ?? 0}，GTP ${selfTest.gtpVersion ?? '未测'}`);

    // 提交：目标目录已存在（但校验未过）时移到 .broken 保留证据，不覆盖可用版本
    try {
      const stat = await fs.stat(installDir);
      if (stat.isDirectory()) await fs.rename(installDir, `${installDir}.broken-${Date.now()}`);
    } catch { /* 目标不存在 */ }
    await fs.rename(staging, installDir);
    staging = undefined;
    await fs.mkdir(path.join(installDir, 'logs'), { recursive: true });

    // 配置里的路径必须指向最终目录（staging 路径在提交后已不存在）。
    const finalCfg = generateConfigs({
      installDir,
      executable: path.join(installDir, 'bin', path.basename(executable)),
      modelPath: path.join(installDir, 'models', path.basename(modelPath)),
      backend: options.engine.backend,
      version: options.engine.version,
      ...(options.threads ? { threads: options.threads } : {}),
      ...(options.maxVisits !== undefined ? { maxVisits: options.maxVisits } : {}),
    });
    await fs.writeFile(path.join(installDir, 'analysis.cfg'), finalCfg.analysisCfg, 'utf8');
    await fs.writeFile(path.join(installDir, 'gtp.cfg'), finalCfg.gtpCfg, 'utf8');
    const installedFiles = [
      { path: 'bin/' + path.basename(executable), size: options.engine.size, sha256: options.engine.sha256 },
      { path: 'models/' + path.basename(modelPath), size: options.model.size, sha256: options.model.sha256 },
      { path: 'analysis.cfg', size: Buffer.byteLength(finalCfg.analysisCfg), sha256: await sha256OfText(finalCfg.analysisCfg) },
      { path: 'gtp.cfg', size: Buffer.byteLength(finalCfg.gtpCfg), sha256: await sha256OfText(finalCfg.gtpCfg) },
    ];

    const instance: EngineInstance = {
      id: finalId,
      engineVersion: options.engine.version,
      modelId: options.model.id,
      installDir,
      executable: path.join(installDir, 'bin', path.basename(executable)),
      modelPath: path.join(installDir, 'models', path.basename(modelPath)),
      configPath: path.join(installDir, 'analysis.cfg'),
      backend: options.engine.backend,
      installedAt: new Date().toISOString(),
      engineSha256: options.engine.sha256,
      modelSha256: options.model.sha256,
    };

    const installation: InstallationRecord = {
      schemaVersion: 1,
      installerVersion: INSTALLER_VERSION,
      installedAt: instance.installedAt,
      platform,
      engine: options.engine,
      model: options.model,
      files: installedFiles,
      config: finalCfg.engineConfig,
    };
    const records = await writeRecords(installDir, {
      installation,
      environment: { schemaVersion: 1, detectedAt: new Date().toISOString(), platform },
      verification: { schemaVersion: 1, verifiedAt: new Date().toISOString(), selfTest, files: installedFiles },
      instance,
    });
    await upsertEngine(instance, registryPath);
    await appendLog(path.join(installDir, 'install.log'), `READY ${instance.id} ${instance.installDir}`);
    move('READY', '部署完成并注册');
    return { instance, state: 'READY', reused: false, selfTest, records, durationMs: Date.now() - started };
  } catch (error) {
    if (staging) await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
    if (!['CANCELLED', 'ROLLING_BACK'].includes(machine.state)) {
      try { machine.transition(options.signal?.aborted ? 'CANCELLED' : 'ROLLING_BACK'); } catch { /* 状态已不可变更 */ }
    }
    try { machine.transition(options.signal?.aborted ? 'CANCELLED' : 'FAILED'); } catch { /* 忽略 */ }
    const message = error instanceof Error ? error.message : String(error);
    await appendLog(logFile, `FAILED ${message}`);
    options.onProgress?.({ state: options.signal?.aborted ? 'CANCELLED' : 'FAILED', message });
    throw error;
  }
}

async function sha256OfText(text: string): Promise<string> {
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(text).digest('hex');
}

export interface SelfTestInput {
  executable: string;
  modelPath: string;
  analysisCfg: string;
  gtpCfg: string;
  maxVisits: number;
  gtp: boolean;
}

/** 真实启动引擎 + 一次空盘分析；可选 GTP 握手。失败时保留错误，不伪造通过。 */
export async function runSelfTest(input: SelfTestInput): Promise<SelfTestResult> {
  const started = Date.now();
  const engine = new KataGoEngine({
    executable: input.executable,
    modelPath: input.modelPath,
    configPath: input.analysisCfg,
    healthCheckIntervalMs: 0,
    startupTimeoutMs: 60_000,
    gracefulStopMs: 3_000,
    env: { NODE_OPTIONS: '' },
  });
  try {
    await engine.start();
    const health = await engine.health(10_000);
    const evaluation = await engine.analyze({
      size: { w: 19, h: 19 }, komi: 7.5, rules: 'chinese',
      initialStones: [], initialPlayer: 'B', moves: [], nodeIds: [],
    }, { maxVisits: input.maxVisits, includeOwnership: false, topN: 3 });
    await engine.stop();
    let gtpVersion: string | undefined;
    if (input.gtp) {
      const gtp = await gtpHandshake({ executable: input.executable, modelPath: input.modelPath, configPath: input.gtpCfg });
      if (!gtp.ok) return { ok: false, engineVersion: health.version, error: `GTP 握手失败：${gtp.error}`, durationMs: Date.now() - started };
      gtpVersion = gtp.version;
    }
    return {
      ok: true,
      engineVersion: health.version,
      ...(gtpVersion ? { gtpVersion } : {}),
      candidates: evaluation.candidates.length,
      visits: evaluation.visits,
      durationMs: Date.now() - started,
    };
  } catch (error) {
    await engine.stop().catch(() => {});
    return { ok: false, error: error instanceof Error ? error.message : String(error), durationMs: Date.now() - started };
  }
}

function stateLabel(state: DeployState): string {
  return state;
}
