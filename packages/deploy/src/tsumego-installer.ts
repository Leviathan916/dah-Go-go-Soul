import { promises as fs } from 'node:fs';
import path from 'node:path';
import { sha256File } from './checksum';
import { acquireResource } from './download';
import { assertManifest } from './manifest';
import type {
  TsumegoPackInstallOptions,
  TsumegoPackInstallResult,
  TsumegoPackInstance,
} from './types';

const PACK_RECORD_FILE = 'installed-pack.json';

/**
 * 一键下载、校验并安装 MakaGO / SGF 离线死活题库包到 destDir/tsumego/<pack.id>/。
 * 支持断点续传、镜像回退、SHA-256 校验与幂等复用。
 */
export async function installTsumegoPack(options: TsumegoPackInstallOptions): Promise<TsumegoPackInstallResult> {
  const start = Date.now();
  const { pack, destDir, onProgress } = options;
  assertManifest(pack);
  if (pack.kind !== 'tsumego-pack') {
    throw new Error(`期望 kind=tsumego-pack，实际为 ${pack.kind}`);
  }
  if (!options.allowUnverified && pack.compatibility !== 'verified') {
    throw new Error(`题库 ${pack.id} 兼容性状态为 ${pack.compatibility}，未显式允许安装`);
  }

  const installDir = path.join(destDir, 'tsumego', pack.id);
  const filePath = path.join(installDir, pack.filename);
  const recordPath = path.join(installDir, PACK_RECORD_FILE);

  // 1. 幂等检查：若目标文件已存在且 SHA-256 一致，直接复用
  try {
    const existingSha = await sha256File(filePath);
    if (existingSha.toLowerCase() === pack.sha256.toLowerCase()) {
      const instance: TsumegoPackInstance = {
        id: pack.id,
        version: pack.version,
        installDir,
        filePath,
        problemCount: pack.problemCount,
        rankRange: pack.rankRange,
        format: pack.format,
        sha256: existingSha,
        installedAt: new Date().toISOString(),
      };
      onProgress?.({ state: 'READY', message: `死活题库 ${pack.id} 已就绪（复用本地缓存）`, percent: 100 });
      return { instance, reused: true, durationMs: Date.now() - start };
    }
  } catch { /* 尚未安装，进入下载流程 */ }

  onProgress?.({ state: 'DOWNLOADING_TSUMEGO_PACK', message: `正在下载死活题库 ${pack.id}（${pack.problemCount} 题）…`, percent: 0 });
  const cacheDir = options.cacheDir ?? path.join(destDir, 'cache');
  const cachedPath = await acquireResource(pack.source, {
    cacheDir,
    filename: pack.filename,
    size: pack.size,
    sha256: pack.sha256,
    offline: options.offline,
    signal: options.signal,
    onProgress: (received, total) => {
      const pct = total > 0 ? Math.min(95, Math.round((received / total) * 95)) : undefined;
      onProgress?.({ state: 'DOWNLOADING_TSUMEGO_PACK', message: `下载 ${pack.filename}…`, percent: pct });
    },
  });

  onProgress?.({ state: 'INSTALLING', message: `正在写入题库目录 ${installDir}…`, percent: 96 });
  await fs.mkdir(installDir, { recursive: true });
  const tmpFile = `${filePath}.tmp-${process.pid}`;
  await fs.copyFile(cachedPath, tmpFile);
  await fs.rename(tmpFile, filePath);

  const instance: TsumegoPackInstance = {
    id: pack.id,
    version: pack.version,
    installDir,
    filePath,
    problemCount: pack.problemCount,
    rankRange: pack.rankRange,
    format: pack.format,
    sha256: pack.sha256,
    installedAt: new Date().toISOString(),
  };
  await fs.writeFile(recordPath, `${JSON.stringify(instance, null, 2)}\n`, 'utf8');
  onProgress?.({ state: 'READY', message: `死活题库 ${pack.id} 安装完成`, percent: 100 });

  return { instance, reused: false, durationMs: Date.now() - start };
}

/** 列出 destDir/tsumego/ 下已安装且校验记录完整的离线死活题库。 */
export async function listInstalledTsumegoPacks(destDir: string): Promise<TsumegoPackInstance[]> {
  const root = path.join(destDir, 'tsumego');
  const out: TsumegoPackInstance[] = [];
  let entries: string[] = [];
  try {
    entries = await fs.readdir(root);
  } catch {
    return out;
  }
  for (const name of entries) {
    const recPath = path.join(root, name, PACK_RECORD_FILE);
    try {
      const raw = JSON.parse(await fs.readFile(recPath, 'utf8')) as TsumegoPackInstance;
      await fs.stat(raw.filePath);
      out.push(raw);
    } catch { /* 忽略损坏或不完整的目录 */ }
  }
  return out;
}
