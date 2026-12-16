import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statfsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ArchKind, BackendKind, OsKind, PlatformInfo } from './types';

export interface DetectOptions {
  platform?: NodeJS.Platform;
  arch?: string;
  kernelRelease?: string;
  totalMem?: number;
  freeMem?: number;
  cpuCount?: number;
  probeDir?: string;
  /** 测试注入：是否存在原生 Android 用户态 */
  hasSystemBin?: boolean;
  hasNvidia?: boolean;
  hasOpenCl?: boolean;
}

function osKind(platform: NodeJS.Platform): OsKind {
  if (platform === 'win32') return 'windows';
  if (platform === 'darwin') return 'macos';
  return 'linux';
}

function archKind(arch: string): ArchKind {
  if (arch === 'arm64' || arch === 'aarch64') return 'arm64';
  if (arch === 'x64' || arch === 'amd64') return 'x64';
  return 'other';
}

function roundMB(bytes: number): number {
  return Math.round(bytes / 1024 / 1024);
}

/** 只做可验证的检测；无法确认的后端标 unknown，不猜测。 */
export function detectPlatform(options: DetectOptions = {}): PlatformInfo {
  const platform = options.platform ?? process.platform;
  const arch = archKind(options.arch ?? process.arch);
  let kernelRelease = options.kernelRelease;
  if (kernelRelease === undefined) {
    kernelRelease = os.release();
    if (platform === 'linux') {
      try { kernelRelease = readFileSync('/proc/version', 'utf8').trim(); } catch { /* 受限环境退回 os.release() */ }
    }
  }
  const androidKernel = /android/i.test(kernelRelease);
  const hasSystemBin = options.hasSystemBin ?? existsSync('/system/bin/linker64');
  const runtime: PlatformInfo['runtime'] = androidKernel
    ? hasSystemBin ? 'native' : 'linux-container'
    : 'native';
  const abi: PlatformInfo['abi'] = platform === 'win32' ? 'msvc'
    : androidKernel && hasSystemBin ? 'bionic'
      : platform === 'linux' ? 'gnu' : 'unknown';

  let backend: BackendKind = 'cpu';
  if (options.hasNvidia ?? (existsSync('/dev/nvidia0') || process.env.CUDA_VISIBLE_DEVICES !== undefined)) {
    backend = 'cuda';
  } else if (options.hasOpenCl ?? (existsSync('/usr/lib/aarch64-linux-gnu/libOpenCL.so.1') || existsSync('/usr/lib/x86_64-linux-gnu/libOpenCL.so.1'))) {
    backend = 'opencl';
  }

  let freeDiskMB: number | undefined;
  try {
    const stats = statfsSync(options.probeDir ?? process.cwd());
    freeDiskMB = roundMB(stats.bsize * stats.bavail);
  } catch { /* 某些文件系统不支持 statfs，保留 undefined */ }

  return {
    os: osKind(platform),
    arch,
    runtime,
    androidKernel,
    abi,
    backend,
    nodeVersion: process.version,
    totalMemMB: roundMB(options.totalMem ?? os.totalmem()),
    freeMemMB: roundMB(options.freeMem ?? os.freemem()),
    ...(freeDiskMB !== undefined ? { freeDiskMB } : {}),
    cpuCount: options.cpuCount ?? (os.cpus().length || (typeof os.availableParallelism === 'function' ? os.availableParallelism() : 1)),
    kernelRelease,
  };
}

/** 供诊断/文档使用：KataGo 二进制的编译后端（调用 `katago version`，失败返回 unknown）。 */
export function probeBinaryVersion(executable: string, timeoutMs = 5000): { version?: string; backend?: string; error?: string } {
  try {
    const out = execFileSync(executable, ['version'], { timeout: timeoutMs, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const version = /KataGo v?([0-9.]+)/.exec(out)?.[1];
    const backend = /Using ([A-Za-z()0-9 ]+) backend/.exec(out)?.[1]?.trim();
    return { ...(version ? { version } : {}), ...(backend ? { backend } : {}) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

export function defaultInstallRoot(): string {
  return path.join(os.homedir(), '.gosoul', 'runtime');
}

export function defaultCacheDir(): string {
  return path.join(os.homedir(), '.gosoul', 'cache');
}
