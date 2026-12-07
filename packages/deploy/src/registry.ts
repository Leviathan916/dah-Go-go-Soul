import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { EngineInstance } from './types';
import { writeJsonAtomic } from './records';

export interface RegistryFile { schemaVersion: 1; engines: EngineInstance[] }

export function defaultRegistryPath(): string {
  return path.join(os.homedir(), '.gosoul', 'engines.json');
}

export async function readRegistry(file = defaultRegistryPath()): Promise<RegistryFile> {
  try {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8')) as RegistryFile;
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.engines)) throw new Error('注册表格式不受支持');
    return parsed;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { schemaVersion: 1, engines: [] };
    throw error;
  }
}

export async function upsertEngine(instance: EngineInstance, file = defaultRegistryPath()): Promise<RegistryFile> {
  const registry = await readRegistry(file);
  const engines = registry.engines.filter((e) => e.installDir !== instance.installDir && e.id !== instance.id);
  engines.push(instance);
  const next = { schemaVersion: 1 as const, engines };
  await writeJsonAtomic(file, next);
  return next;
}

export async function removeEngine(installDir: string, file = defaultRegistryPath()): Promise<RegistryFile> {
  const registry = await readRegistry(file);
  const next = { schemaVersion: 1 as const, engines: registry.engines.filter((e) => e.installDir !== installDir) };
  await writeJsonAtomic(file, next);
  return next;
}
