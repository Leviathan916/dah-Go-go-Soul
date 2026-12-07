import { readFileSync } from 'node:fs';
import type { KataGoConfig } from '@dsh-go/katago-service';
import type { LiveOptions } from '@dsh-go/go-suite';

export interface ServerConfig {
  host?: string;
  port?: number;
  token?: string;
  tokenFile?: string;
  katago: Partial<KataGoConfig>;
  game?: { sgf?: string; komi?: number };
  live?: Partial<LiveOptions>;
  autoAnalyze?: boolean;
}

export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_PORT = 0;

export function loadConfig(path: string): ServerConfig {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as ServerConfig;
  if (!raw || typeof raw !== 'object' || !raw.katago) throw new Error('配置缺少 katago 段');
  return raw;
}

export function validateConfig(config: ServerConfig): string[] {
  const problems: string[] = [];
  if (!config.katago.executable) problems.push('katago.executable 未配置');
  if (!config.katago.modelPath) problems.push('katago.modelPath 未配置');
  if (!config.katago.configPath) problems.push('katago.configPath 未配置');
  if (config.port !== undefined && (!Number.isInteger(config.port) || config.port < 0 || config.port > 65535)) {
    problems.push('port 必须是 0..65535 的整数');
  }
  return problems;
}
