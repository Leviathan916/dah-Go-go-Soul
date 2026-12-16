import { createWriteStream, promises as fs } from 'node:fs';
import { get } from 'node:http';
import { get as getHttps } from 'node:https';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { sha256File } from './checksum';
import type { ResourceSource } from './types';

export interface AcquireOptions {
  cacheDir: string;
  filename: string;
  size: number;
  sha256: string;
  offline?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
  retries?: number;
  onProgress?: (received: number, total: number) => void;
}

function cachePath(cacheDir: string, sha256: string, filename: string): string {
  return path.join(cacheDir, sha256.toLowerCase(), filename);
}

function request(url: string, headers: Record<string, string>, timeoutMs: number, signal?: AbortSignal): Promise<import('node:http').IncomingMessage> {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? getHttps : get;
    const req = lib(url, { headers }, (res) => resolve(res));
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => { req.destroy(new Error(`下载超时（${timeoutMs}ms）：${url}`)); });
    signal?.addEventListener('abort', () => req.destroy(new Error('下载已取消')), { once: true });
  });
}

async function downloadHttp(url: string, dest: string, options: AcquireOptions, attempt = 0): Promise<void> {
  const headers: Record<string, string> = {};
  let start = 0;
  try {
    const stat = await fs.stat(dest);
    start = stat.size;
    if (start > 0) headers.range = `bytes=${start}-`;
  } catch { /* 新文件 */ }

  const res = await request(url, headers, options.timeoutMs ?? 30_000, options.signal);
  const status = res.statusCode ?? 0;
  if (status >= 300 && status < 400 && res.headers.location) {
    res.resume();
    const next = new URL(res.headers.location, url).toString();
    const tmp = `${dest}.tmp-${process.pid}`;
    // 重定向时不要携带已下载的区间，落到临时文件后由调用方重试
    await fs.rm(tmp, { force: true });
    await downloadHttp(next, tmp, { ...options, signal: options.signal }, attempt);
    await fs.rename(tmp, dest);
    return;
  }
  if (status === 416 && start > 0) { res.resume(); return; } // 已完整
  if (status !== 200 && status !== 206) {
    res.resume();
    throw new Error(`下载失败：HTTP ${status} ${url}`);
  }
  if (status === 200) start = 0;
  const total = Number(res.headers['content-length'] ?? 0) + start || options.size;
  let received = start;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length;
      options.onProgress?.(received, total);
      callback(null, chunk);
    },
  });
  const stream = createWriteStream(dest, { flags: start > 0 ? 'a' : 'w' });
  try {
    await pipeline(res, meter, stream);
  } catch (error) {
    if (attempt < (options.retries ?? 2) && !options.signal?.aborted) {
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      return downloadHttp(url, dest, options, attempt + 1);
    }
    throw error;
  }
}

async function copyLocal(source: string, dest: string, options: AcquireOptions): Promise<void> {
  const stat = await fs.stat(source);
  if (stat.size !== options.size) throw new Error(`本地文件大小不符：期望 ${options.size}，实际 ${stat.size}`);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.tmp-${process.pid}`;
  await fs.copyFile(source, tmp);
  await fs.rename(tmp, dest);
}

/**
 * 把资源取到本地缓存并校验。返回可直接安装的缓存路径。
 * - 缓存命中且哈希一致：直接复用；
 * - offline：只允许缓存命中；
 * - local：复制到缓存后再校验；
 * - http(s)：下载（支持 Range 续传）后校验。
 */
export async function acquireResource(source: ResourceSource, options: AcquireOptions): Promise<string> {
  const target = cachePath(options.cacheDir, options.sha256, options.filename);
  const reuse = async (): Promise<boolean> => {
    try {
      const stat = await fs.stat(target);
      if (stat.size !== options.size) return false;
      const sha = await sha256File(target);
      return sha.toLowerCase() === options.sha256.toLowerCase();
    } catch { return false; }
  };
  if (await reuse()) return target;

  if (options.offline) {
    throw new Error(`离线模式：缓存中没有校验通过的 ${options.filename}（${options.sha256}）`);
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.part`;
  await fs.rm(tmp, { force: true });

  if (source.kind === 'local') {
    await copyLocal(source.path, target, options);
  } else {
    const urls = [source.url, ...(source.mirrors ?? [])];
    let lastError: unknown;
    for (const url of urls) {
      try {
        await downloadHttp(url, tmp, options);
        await fs.rename(tmp, target);
        lastError = undefined;
        break;
      } catch (error) {
        lastError = error;
        if (options.signal?.aborted) throw error;
      }
    }
    if (lastError) throw lastError;
  }

  const sha = await sha256File(target);
  if (sha.toLowerCase() !== options.sha256.toLowerCase()) {
    await fs.rm(target, { force: true });
    throw new Error(`校验失败：${options.filename} 期望 ${options.sha256}，实际 ${sha}`);
  }
  const stat = await fs.stat(target);
  if (stat.size !== options.size) {
    await fs.rm(target, { force: true });
    throw new Error(`大小校验失败：期望 ${options.size}，实际 ${stat.size}`);
  }
  return target;
}

export function cacheFilePath(cacheDir: string, sha256: string, filename: string): string {
  return cachePath(cacheDir, sha256, filename);
}
