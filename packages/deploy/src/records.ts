import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { EngineInstance, InstallationRecord, PlatformInfo, SelfTestResult } from './types';

export async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  const tmp = `${file}.tmp-${process.pid}`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await fs.rename(tmp, file);
}

export async function appendLog(file: string, line: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.appendFile(file, `${new Date().toISOString()} ${line}\n`, 'utf8');
}

export interface RecordBundle {
  installation: InstallationRecord;
  environment: { schemaVersion: 1; detectedAt: string; platform: PlatformInfo };
  verification: { schemaVersion: 1; verifiedAt: string; selfTest: SelfTestResult; files: InstallationRecord['files'] };
  instance: EngineInstance;
}

export async function writeRecords(installDir: string, bundle: RecordBundle): Promise<string[]> {
  const files: Record<string, unknown> = {
    'installation-manifest.json': bundle.installation,
    'environment-report.json': bundle.environment,
    'verification-report.json': bundle.verification,
    'engine-config.json': bundle.installation.config,
    'registry-entry.json': bundle.instance,
  };
  const written: string[] = [];
  for (const [name, value] of Object.entries(files)) {
    const file = path.join(installDir, name);
    await writeJsonAtomic(file, value);
    written.push(file);
  }
  return written;
}
