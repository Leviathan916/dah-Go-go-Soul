import { readFileSync } from 'node:fs';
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

export function loadLlmConfig(path = DEFAULT_LLM_CONFIG_PATH): LlmConfig | null {
  try {
    return parseLlmConfig(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return null;
  }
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
