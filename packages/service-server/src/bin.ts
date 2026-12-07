#!/usr/bin/env node
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';

import { loadConfig } from './config';
import { startGosoulServer } from './server';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const configPath = arg('config') ?? process.env.GOSOUL_CONFIG;
if (!configPath) {
  console.error('用法：node --import tsx packages/service-server/src/bin.ts --config /path/to/gosoul.json');
  process.exit(2);
}
const config = loadConfig(resolve(configPath));
const tokenFile = resolve(config.tokenFile ?? `${homedir()}/.gosoul/token`);
let token = config.token ?? process.env.GOSOUL_TOKEN ?? '';
if (!token) {
  mkdirSync(dirname(tokenFile), { recursive: true });
  if (existsSync(tokenFile)) token = readFileSync(tokenFile, 'utf8').trim();
  if (!token) {
    token = randomBytes(24).toString('base64url');
    writeFileSync(tokenFile, `${token}\n`, { mode: 0o600 });
    try { chmodSync(tokenFile, 0o600); } catch { /* 非 POSIX 忽略 */ }
  }
}
if (!token) { console.error('没有可用 token'); process.exit(2); }

const server = await startGosoulServer({ config, token, log: (line) => console.log(`[gosoul] ${line}`) });
console.log(`[gosoul] token 文件：${tokenFile}`);

let closing = false;
const shutdown = async (signal: string): Promise<void> => {
  if (closing) return;
  closing = true;
  console.log(`[gosoul] ${signal}，正在停止…`);
  await server.close();
  process.exit(0);
};
process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
process.on('SIGINT', () => { void shutdown('SIGINT'); });
