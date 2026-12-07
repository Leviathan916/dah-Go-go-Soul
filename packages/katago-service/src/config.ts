import { access } from 'node:fs/promises';
import { mergeConfig, type JsonSchema } from '@dsh-go/dsh-adapter';
import { toKataGoRules } from '@dsh-go/go-core';
import type { KataGoConfig } from './types';

export const DEFAULT_KATAGO_CONFIG: KataGoConfig = {
  executable: 'katago',
  modelPath: '',
  configPath: '',
  prefixArgs: [],
  extraArgs: [],
  overrides: {},
  // 显式列出可选键：mergeConfig 只接受 defaults 中存在的键，否则 cwd/env 会被静默丢弃
  cwd: undefined,
  env: undefined,
  reportAs: 'BLACK',
  startupTimeoutMs: 180_000, // 首次启动可能要做 OpenCL/CUDA 调优
  gracefulStopMs: 3_000,
  healthCheckIntervalMs: 15_000,
  healthTimeoutMs: 5_000,
  maxRestarts: 3,
  restartWindowMs: 60_000,
  restartBackoffMs: 500,
  maxInFlight: 4,
  maxAttempts: 2,
  defaultMaxVisits: 200,
  defaultPVLen: 15,
  rules: undefined,
};

export function resolveConfig(patch: Partial<KataGoConfig> | undefined): KataGoConfig {
  return mergeConfig(DEFAULT_KATAGO_CONFIG, patch);
}

/** 构造 katago 命令行参数。-override-config 强制汇报视角，保证与本服务的换算假设一致。 */
export function buildArgs(cfg: KataGoConfig): string[] {
  const overrides = { reportAnalysisWinratesAs: cfg.reportAs, ...cfg.overrides };
  const o = Object.entries(overrides).map(([k, v]) => `${k}=${v}`).join(',');
  return [...cfg.prefixArgs, 'analysis', '-config', cfg.configPath, '-model', cfg.modelPath, '-override-config', o, ...cfg.extraArgs];
}

/** 启动前自检：返回问题列表（空 = 通过）。executable 若在 PATH 中则无法静态检查，交给 spawn 报错。 */
export async function validateConfig(cfg: KataGoConfig): Promise<string[]> {
  const problems: string[] = [];
  const need = async (label: string, p: string) => {
    if (!p) { problems.push(`${label} 未配置`); return; }
    try { await access(p); } catch { problems.push(`${label} 不存在或不可读: ${p}`); }
  };
  await need('modelPath（模型权重 .bin.gz）', cfg.modelPath);
  await need('configPath（analysis.cfg）', cfg.configPath);
  if (/[\\/]/.test(cfg.executable)) await need('executable', cfg.executable);
  if (cfg.maxInFlight < 1) problems.push('maxInFlight 必须 >= 1');
  if (cfg.rules) {
    try { toKataGoRules(cfg.rules); }
    catch (e) { problems.push(`rules 配置不受支持：${(e as Error).message}`); }
  }
  return problems;
}

/** 给 DSH 配置界面用的 JSON Schema */
export const KATAGO_CONFIG_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    executable: { type: 'string', description: 'katago 可执行文件路径或命令名', default: 'katago' },
    modelPath: { type: 'string', description: '模型权重 .bin.gz 路径' },
    configPath: { type: 'string', description: 'analysis.cfg 路径' },
    prefixArgs: { type: 'array', items: { type: 'string' } },
    extraArgs: { type: 'array', items: { type: 'string' } },
    overrides: { type: 'object', description: '-override-config 键值，如 numSearchThreads' },
    reportAs: { enum: ['BLACK', 'WHITE', 'SIDETOMOVE'], default: 'BLACK' },
    startupTimeoutMs: { type: 'integer', minimum: 1000, default: 180000 },
    healthCheckIntervalMs: { type: 'integer', minimum: 0, default: 15000 },
    maxRestarts: { type: 'integer', minimum: 0, default: 3 },
    maxInFlight: { type: 'integer', minimum: 1, default: 4 },
    defaultMaxVisits: { type: 'integer', minimum: 1, default: 200 },
    autoStart: { type: 'boolean', default: true, description: '插件加载时自动启动引擎' },
    rules: {
      type: 'object',
      description: '可选的结构化默认规则；必须能精确映射到 KataGo（chinese / japanese / tromp-taylor）',
      properties: {
        scoring: { enum: ['area', 'territory'] },
        ko: { enum: ['simple', 'positional', 'situational'] },
        suicide: { type: 'boolean' },
        komi: { type: 'number' },
      },
      required: ['scoring', 'ko', 'suicide', 'komi'],
    },
  },
  required: ['modelPath', 'configPath'],
};
