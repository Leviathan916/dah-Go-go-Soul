import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { MockProvider } from './mock';
import { OpenAICompatibleProvider, AnthropicClaudeProvider, GoogleGeminiProvider } from './providers';
import type { LlmConfig, LlmProvider, LlmProviderName } from './types';

export const DEFAULT_LLM_CONFIG_PATH = join(homedir(), '.gosoul', 'llm.json');

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 解析 ~/.gosoul/llm.json；禁止把 apiKey 写进仓库。 */
export function parseLlmConfig(raw: unknown): LlmConfig | null {
  if (!isObj(raw)) return null;
  const provider = raw.provider;
  if (provider !== 'mock' && provider !== 'openai' && provider !== 'anthropic' && provider !== 'gemini') return null;
  const cfg: LlmConfig = { provider: provider as LlmProviderName };
  if (typeof raw.baseUrl === 'string' && raw.baseUrl) cfg.baseUrl = raw.baseUrl;
  if (typeof raw.apiKey === 'string' && raw.apiKey) cfg.apiKey = raw.apiKey;
  if (typeof raw.model === 'string' && raw.model) cfg.model = raw.model;
  if (typeof raw.timeoutMs === 'number' && Number.isFinite(raw.timeoutMs) && raw.timeoutMs > 0) cfg.timeoutMs = raw.timeoutMs;
  if (typeof raw.jsonMode === 'boolean') cfg.jsonMode = raw.jsonMode;
  return cfg;
}

const envConfig = (): LlmConfig | null => {
  const provider = process.env.GOSOUL_LLM_PROVIDER;
  if (!provider) return null;
  const raw: Record<string, unknown> = { provider };
  if (process.env.GOSOUL_LLM_BASE_URL) raw.baseUrl = process.env.GOSOUL_LLM_BASE_URL;
  if (process.env.GOSOUL_LLM_API_KEY) raw.apiKey = process.env.GOSOUL_LLM_API_KEY;
  if (process.env.GOSOUL_LLM_MODEL) raw.model = process.env.GOSOUL_LLM_MODEL;
  if (process.env.GOSOUL_LLM_TIMEOUT_MS) raw.timeoutMs = Number(process.env.GOSOUL_LLM_TIMEOUT_MS);
  if (process.env.GOSOUL_LLM_JSON_MODE) raw.jsonMode = process.env.GOSOUL_LLM_JSON_MODE !== '0';
  return parseLlmConfig(raw);
};

export function saveLlmConfig(config: LlmConfig, path = DEFAULT_LLM_CONFIG_PATH): void {
  const dir = path.slice(0, path.lastIndexOf('/'));
  if (dir) mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
}

export function loadLlmConfig(path = DEFAULT_LLM_CONFIG_PATH): LlmConfig | null {
  let fileCfg: LlmConfig | null = null;
  try {
    fileCfg = parseLlmConfig(JSON.parse(readFileSync(path, 'utf8')));
  } catch { /* 文件不存在时允许 env-only */ }
  return envConfig() ?? fileCfg;
}

/** 无配置返回 null；调用方必须降级到确定性 CommentaryTask。 */
export function createLlmProvider(config: LlmConfig | null): LlmProvider | null {
  if (!config) return null;
  if (config.provider === 'mock') return new MockProvider();
  if (config.provider === 'openai') {
    if (!config.baseUrl) return null;
    return new OpenAICompatibleProvider(config);
  }
  if (config.provider === 'anthropic') {
    if (!config.apiKey) return null;
    return new AnthropicClaudeProvider(config);
  }
  if (config.provider === 'gemini') {
    if (!config.apiKey) return null;
    return new GoogleGeminiProvider(config);
  }
  return null;
}
