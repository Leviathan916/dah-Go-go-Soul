/** 一键部署门面：复用 @gosoul/deploy 安装器，给 UI 提供状态/幂等安装结果。 */
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createManifestFromFile, detectPlatform, installKataGo, readRegistry, type EngineManifest, type ModelManifest } from '@gosoul/deploy';

export type DeployStateView = 'NOT_INSTALLED' | 'INSTALLING' | 'INSTALLED' | 'REPAIR_REQUIRED' | 'FAILED';

export interface DeployStatusView {
  status: DeployStateView;
  task_id: string | null;
  version?: string;
  installDir?: string;
  executable?: string;
  modelPath?: string;
  error?: string;
  message: string;
}

export interface DeployServiceOptions {
  sourceExecutable: string;
  sourceModel: string;
  destDir?: string;
  cacheDir?: string;
  registryPath?: string;
}

const LOCK_STALE_MS = 30 * 60 * 1000;

export class DeployService {
  private readonly destDir: string;
  private readonly cacheDir: string;
  private readonly registryPath: string;
  constructor(private readonly options: DeployServiceOptions) {
    this.destDir = options.destDir ?? path.join(os.homedir(), '.gosoul', 'runtime');
    this.cacheDir = options.cacheDir ?? path.join(os.homedir(), '.gosoul', 'cache');
    this.registryPath = options.registryPath ?? path.join(os.homedir(), '.gosoul', 'engines.json');
  }

  private get lockPath(): string { return path.join(this.destDir, '.install.lock'); }

  async status(): Promise<DeployStatusView> {
    const lock = await this.readLock();
    if (lock) return { status: 'INSTALLING', task_id: lock.taskId, message: '安装任务进行中' };

    const registry = await readRegistry(this.registryPath).catch(() => ({ schemaVersion: 1 as const, engines: [] }));
    const instance = registry.engines[0];
    if (!instance) return { status: 'NOT_INSTALLED', task_id: null, message: '尚未安装 KataGo 引擎' };

    try {
      const record = JSON.parse(await fs.readFile(path.join(instance.installDir, 'installation-manifest.json'), 'utf8')) as { files: Array<{ path: string; size: number; sha256: string }> };
      for (const file of record.files) {
        const stat = await fs.stat(path.join(instance.installDir, file.path));
        if (stat.size !== file.size) throw new Error(`文件大小不符：${file.path}`);
      }
      return {
        status: 'INSTALLED', task_id: null, version: instance.engineVersion,
        installDir: instance.installDir, executable: instance.executable, modelPath: instance.modelPath,
        message: 'KataGo 已就绪',
      };
    } catch (e) {
      return {
        status: 'REPAIR_REQUIRED', task_id: null, version: instance.engineVersion,
        installDir: instance.installDir, error: e instanceof Error ? e.message : String(e),
        message: '引擎文件异常，需要修复',
      };
    }
  }

  /** 幂等安装：已安装返回 already；安装中返回当前任务；失败不覆盖旧版本。 */
  async install(): Promise<DeployStatusView> {
    const before = await this.status();
    if (before.status === 'INSTALLED') return { ...before, message: 'KataGo 已安装，无需重复下载' };
    if (before.status === 'INSTALLING') return { ...before, message: '已有安装任务正在执行' };
    await fs.mkdir(this.destDir, { recursive: true });
    const taskId = randomUUID();
    if (!await this.acquireLock(taskId)) return { ...(await this.status()), message: '已有安装任务正在执行' };
    try {
      const platform = detectPlatform({ probeDir: this.destDir });
      const engine = await createManifestFromFile({
        file: this.options.sourceExecutable,
        id: 'katago',
        version: '1.18.2',
        kind: 'engine',
        platform: { os: platform.os, arch: platform.arch, abi: platform.abi },
        backend: platform.backend === 'unknown' ? 'cpu' : platform.backend,
        license: 'MPL-2.0',
        compatibility: 'verified',
        provenance: { project: 'KataGo', upstream: 'https://github.com/lightvector/KataGo', buildNotes: 'one-click local source', acquiredAt: new Date().toISOString() },
      }) as EngineManifest;
      const model = await createManifestFromFile({
        file: this.options.sourceModel,
        id: path.basename(this.options.sourceModel).replace(/\.bin\.gz$/i, ''),
        version: 'local',
        kind: 'model',
        license: 'KataGo model (see upstream)',
        compatibility: 'verified',
        provenance: { project: 'KataGo models', upstream: 'https://katagotraining.org/', acquiredAt: new Date().toISOString() },
      }) as ModelManifest;
      const result = await installKataGo({
        destDir: this.destDir, cacheDir: this.cacheDir, registryPath: this.registryPath,
        engine, model, platform, gtpSelfTest: true, maxVisits: 64,
      });
      return {
        status: 'INSTALLED', task_id: taskId, version: result.instance.engineVersion,
        installDir: result.instance.installDir, executable: result.instance.executable,
        modelPath: result.instance.modelPath, message: 'KataGo 安装完成',
      };
    } catch (e) {
      return { status: 'FAILED', task_id: taskId, error: e instanceof Error ? e.message : String(e), message: '安装失败' };
    } finally {
      await fs.rm(this.lockPath, { force: true }).catch(() => {});
    }
  }

  private async acquireLock(taskId: string): Promise<boolean> {
    try {
      const handle = await fs.open(this.lockPath, 'wx');
      await handle.writeFile(JSON.stringify({ taskId, startedAt: new Date().toISOString() }), 'utf8');
      await handle.close();
      return true;
    } catch { return false; }
  }

  private async readLock(): Promise<{ taskId: string } | null> {
    try {
      const raw = JSON.parse(await fs.readFile(this.lockPath, 'utf8')) as { taskId?: string; startedAt?: string };
      const age = Date.now() - new Date(raw.startedAt ?? 0).getTime();
      if (age > LOCK_STALE_MS) { await fs.rm(this.lockPath, { force: true }); return null; }
      return { taskId: raw.taskId ?? 'unknown' };
    } catch { return null; }
  }
}
