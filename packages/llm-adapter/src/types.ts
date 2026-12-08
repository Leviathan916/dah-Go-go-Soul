export type LlmProviderName = 'mock' | 'openai' | 'anthropic' | 'gemini';

export interface LlmRequest {
  /** 系统提示词；不允许包含未脱敏的密钥 */
  system?: string;
  prompt: string;
  temperature?: number;
  maxTokens?: number;
  /** 仅用于日志/UI 显示，不传给 Provider */
  label?: string;
}

export interface LlmResponse<T> {
  value: T;
  raw: string;
  provider: LlmProviderName;
  model: string;
  attempts: number;
}

export interface LlmProvider {
  readonly name: LlmProviderName;
  readonly model: string;
  completeStructured<T>(
    request: LlmRequest,
    validate: (raw: unknown) => T,
  ): Promise<LlmResponse<T>>;
}

export interface LlmConfig {
  provider: LlmProviderName;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  /** 是否请求服务端 JSON mode；部分本地模型不支持 */
  jsonMode?: boolean;
}

export class LlmError extends Error {
  readonly code: string;
  readonly attempts: number;
  constructor(code: string, message: string, attempts = 0) {
    super(message);
    this.name = 'LlmError';
    this.code = code;
    this.attempts = attempts;
  }
}

export const DEFAULT_LLM_TIMEOUT_MS = 20_000;
