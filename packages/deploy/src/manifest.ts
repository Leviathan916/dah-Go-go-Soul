import { promises as fs } from 'node:fs';
import path from 'node:path';
import { sha256File } from './checksum';
import type { EngineManifest, Manifest, ModelManifest, PlatformInfo, Provenance, ResourceSource, TsumegoPackManifest } from './types';

export interface ManifestProblem { field: string; message: string }

const PLACEHOLDERS = /^(PINNED_VERSION|OFFICIAL_RELEASE_URL|VERIFIED_SHA256|REPLACE.*|TODO|TBD)$/i;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sourceProblems(source: unknown): ManifestProblem[] {
  if (!isObject(source)) return [{ field: 'source', message: 'source 必须是对象' }];
  if (source.kind === 'local') {
    if (typeof source.path !== 'string' || source.path.length === 0) return [{ field: 'source.path', message: '本地资源必须给出 path' }];
    return [];
  }
  if (source.kind === 'http' || source.kind === 'https') {
    if (typeof source.url !== 'string' || !/^https?:\/\//i.test(source.url)) {
      return [{ field: 'source.url', message: '下载源必须是 http(s) URL' }];
    }
    if (PLACEHOLDERS.test(source.url)) return [{ field: 'source.url', message: '下载源仍是占位符' }];
    return [];
  }
  return [{ field: 'source.kind', message: 'source.kind 必须是 local/http/https' }];
}

/** 校验 Manifest；占位符、缺失哈希、负尺寸都视为错误。 */
export function validateManifest(manifest: unknown): ManifestProblem[] {
  const problems: ManifestProblem[] = [];
  if (!isObject(manifest)) return [{ field: '$', message: 'manifest 必须是对象' }];
  if (manifest.schemaVersion !== 1) problems.push({ field: 'schemaVersion', message: '必须为 1' });
  if (manifest.kind !== 'engine' && manifest.kind !== 'model' && manifest.kind !== 'tsumego-pack') problems.push({ field: 'kind', message: '必须是 engine、model 或 tsumego-pack' });
  for (const field of ['id', 'version', 'filename'] as const) {
    if (typeof manifest[field] !== 'string' || manifest[field].length === 0) problems.push({ field, message: '必须是非空字符串' });
  }
  if (typeof manifest.size !== 'number' || !Number.isInteger(manifest.size) || manifest.size <= 0) {
    problems.push({ field: 'size', message: '必须是正整数（字节）' });
  }
  if (typeof manifest.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(manifest.sha256) || PLACEHOLDERS.test(manifest.sha256)) {
    problems.push({ field: 'sha256', message: '必须是 64 位十六进制 SHA-256（不能是占位符）' });
  }
  problems.push(...sourceProblems(manifest.source));
  if (typeof manifest.license !== 'string' || manifest.license.length === 0) problems.push({ field: 'license', message: '必须记录许可证' });
  if (!isObject(manifest.provenance) || typeof manifest.provenance.project !== 'string' || typeof manifest.provenance.upstream !== 'string') {
    problems.push({ field: 'provenance', message: '必须记录 project 与 upstream' });
  }
  if (manifest.kind === 'engine') {
    if (!isObject(manifest.platform) || typeof manifest.platform.os !== 'string' || typeof manifest.platform.arch !== 'string') {
      problems.push({ field: 'platform', message: '引擎必须声明 platform.os / platform.arch' });
    }
    if (typeof manifest.backend !== 'string') problems.push({ field: 'backend', message: '引擎必须声明 backend' });
    if (!['verified', 'unverified', 'planned'].includes(String(manifest.compatibility))) {
      problems.push({ field: 'compatibility', message: '必须是 verified/unverified/planned' });
    }
  }
  if (manifest.kind === 'model' && !['verified', 'unverified', 'planned'].includes(String(manifest.compatibility))) {
    problems.push({ field: 'compatibility', message: '必须是 verified/unverified/planned' });
  }
  if (manifest.kind === 'tsumego-pack') {
    if (typeof manifest.problemCount !== 'number' || !Number.isInteger(manifest.problemCount) || manifest.problemCount <= 0) {
      problems.push({ field: 'problemCount', message: '必须是正整数' });
    }
    if (!Array.isArray(manifest.rankRange) || manifest.rankRange.length !== 2) {
      problems.push({ field: 'rankRange', message: '必须是长度为 2 的级别区间数组，如 ["30k", "9d"]' });
    }
    if (!['makago-sgf', 'sgf-collection', 'makago-zip'].includes(String(manifest.format))) {
      problems.push({ field: 'format', message: '必须是 makago-sgf / sgf-collection / makago-zip' });
    }
    if (!['verified', 'unverified', 'planned'].includes(String(manifest.compatibility))) {
      problems.push({ field: 'compatibility', message: '必须是 verified/unverified/planned' });
    }
  }
  return problems;
}

export function assertManifest(manifest: unknown): asserts manifest is Manifest {
  const problems = validateManifest(manifest);
  if (problems.length) throw new Error(`Manifest 校验失败：\n- ${problems.map((p) => `${p.field}: ${p.message}`).join('\n- ')}`);
}

export async function loadManifest(file: string): Promise<Manifest> {
  const parsed: unknown = JSON.parse(await fs.readFile(file, 'utf8'));
  assertManifest(parsed);
  return parsed;
}

export function enginePlatformCompatible(engine: EngineManifest, platform: PlatformInfo): { ok: boolean; reason?: string } {
  const os = platform.os === 'android' ? 'android' : platform.os;
  if (engine.platform.os !== os) return { ok: false, reason: `引擎面向 ${engine.platform.os}，当前 ${os}` };
  if (engine.platform.arch !== platform.arch) return { ok: false, reason: `引擎面向 ${engine.platform.arch}，当前 ${platform.arch}` };
  if (engine.backend !== 'cpu' && engine.backend !== platform.backend) {
    return { ok: false, reason: `引擎后端 ${engine.backend} 与当前可用后端 ${platform.backend} 不匹配` };
  }
  if (engine.platform.abi && platform.abi !== 'unknown' && engine.platform.abi !== platform.abi) {
    return { ok: false, reason: `ABI 不匹配：引擎 ${engine.platform.abi}，当前 ${platform.abi}` };
  }
  return { ok: true };
}

export interface CreateManifestOptions {
  file: string;
  id?: string;
  version: string;
  platform?: { os: string; arch: string; abi?: string };
  backend?: string;
  license: string;
  provenance: Provenance;
  kind: 'engine' | 'model' | 'tsumego-pack';
  compatibility?: 'verified' | 'unverified' | 'planned';
  source?: ResourceSource;
  network?: ModelManifest['network'];
  problemCount?: number;
  rankRange?: [string, string];
  format?: TsumegoPackManifest['format'];
}

/** 从本地文件生成 Manifest；哈希与大小来自真实文件。 */
export async function createManifestFromFile(options: CreateManifestOptions): Promise<Manifest> {
  const stat = await fs.stat(options.file);
  const sha256 = await sha256File(options.file);
  const base = {
    schemaVersion: 1 as const,
    id: options.id ?? path.basename(options.file),
    version: options.version,
    filename: path.basename(options.file),
    size: stat.size,
    sha256,
    source: options.source ?? { kind: 'local' as const, path: path.resolve(options.file) },
    license: options.license,
    provenance: options.provenance,
    compatibility: options.compatibility ?? 'verified',
  };
  if (options.kind === 'engine') {
    if (!options.platform || !options.backend) throw new Error('生成引擎 Manifest 需要 platform 与 backend');
    return {
      ...base,
      kind: 'engine',
      platform: options.platform as EngineManifest['platform'],
      backend: options.backend as EngineManifest['backend'],
    };
  }
  if (options.kind === 'tsumego-pack') {
    return {
      ...base,
      kind: 'tsumego-pack',
      problemCount: options.problemCount ?? 1,
      rankRange: options.rankRange ?? ['30k', '9d'],
      format: options.format ?? 'makago-sgf',
    };
  }
  return { ...base, kind: 'model', ...(options.network ? { network: options.network } : {}) };
}

export function describePlatform(platform: PlatformInfo): string {
  return `${platform.os}/${platform.arch} · ${platform.runtime} · ${platform.abi} · backend=${platform.backend} · kernel=${platform.androidKernel ? 'android' : 'other'}`;
}
