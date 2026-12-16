import { LlmError, type LlmConfig, type LlmProvider, type LlmRequest, type LlmResponse } from './types';

const extractJson = (text: string): unknown => {
  let t = text.trim();
  if (t.startsWith('```')) {
    t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  try { return JSON.parse(t); } catch { /* continue */ }
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
  throw new Error('LLM 返回不是合法 JSON');
};

const withTimeout = async <T>(fn: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> => {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new LlmError('TIMEOUT', `LLM 请求超过 ${timeoutMs}ms`, 0));
    }, timeoutMs);
  });
  try { return await Promise.race([fn(controller.signal), timeout]); }
  finally { if (timer) clearTimeout(timer); }
};

const redact = (text: string): string => text
  .replace(/key=[^&\s]+/gi, 'key=***')
  .replace(/api[_-]?key["']?\s*[:=]\s*["']?[^\s,"']+/gi, 'apiKey=***');

const postJson = async (url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal): Promise<unknown> => {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
  } catch (e) {
    throw new LlmError('NETWORK_ERROR', redact(e instanceof Error ? e.message : String(e)), 0);
  }
  const text = await res.text();
  if (!res.ok) throw new LlmError('HTTP_ERROR', redact(`LLM HTTP ${res.status}: ${text.slice(0, 300)}`), 0);
  try { return JSON.parse(text); } catch { throw new LlmError('BAD_JSON_RESPONSE', 'LLM 响应不是 JSON', 0); }
};

abstract class RetryingProvider implements LlmProvider {
  abstract readonly name: LlmProvider['name'];
  readonly model: string;
  protected readonly config: LlmConfig;
  protected constructor(config: LlmConfig, fallbackModel: string) {
    this.config = config;
    this.model = config.model ?? fallbackModel;
  }

  protected abstract call(request: LlmRequest, signal: AbortSignal): Promise<string>;

  /** 允许 Provider 在重试前调整请求形态（例如去掉不兼容的 response_format）。 */
  protected beforeRetry(_error: unknown, _attempt: number): void {}

  async completeStructured<T>(request: LlmRequest, validate: (raw: unknown) => T): Promise<LlmResponse<T>> {
    const timeoutMs = this.config.timeoutMs ?? 20_000;
    let last: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const text = await withTimeout((signal) => this.call(request, signal), timeoutMs);
        const value = validate(extractJson(text));
        return { value, raw: text, provider: this.name, model: this.model, attempts: attempt + 1 };
      } catch (e) {
        last = e;
        this.beforeRetry(e, attempt);
        if (attempt === 1) break;
      }
    }
    throw last instanceof LlmError ? last : new LlmError('LLM_FAILED', last instanceof Error ? last.message : String(last), 2);
  }
}

export class OpenAICompatibleProvider extends RetryingProvider {
  readonly name = 'openai' as const;
  private dropJsonMode = false;
  constructor(config: LlmConfig) { super(config, 'gpt-4o-mini'); }

  protected override beforeRetry(error: unknown, _attempt: number): void {
    if (this.config.jsonMode !== false && !this.dropJsonMode && error instanceof LlmError && error.code === 'HTTP_ERROR' && /HTTP 400/.test(error.message)) {
      this.dropJsonMode = true;
    }
  }

  protected async call(request: LlmRequest, signal: AbortSignal): Promise<string> {
    if (!this.config.baseUrl) throw new LlmError('MISSING_BASE_URL', 'OpenAI-compatible 需要 baseUrl');
    const url = `${this.config.baseUrl.replace(/\/$/, '')}/chat/completions`;
    const body: Record<string, unknown> = {
      model: this.model,
      messages: [
        ...(request.system ? [{ role: 'system', content: request.system }] : []),
        { role: 'user', content: request.prompt },
      ],
      temperature: request.temperature ?? 0.2,
      max_tokens: request.maxTokens ?? 1800,
    };
    if (this.config.jsonMode !== false && !this.dropJsonMode) body.response_format = { type: 'json_object' };
    const json = await postJson(url, { authorization: `Bearer ${this.config.apiKey ?? ''}` }, body, signal);
    const content = (json as { choices?: Array<{ message?: { content?: string } }> }).choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new LlmError('BAD_PROVIDER_RESPONSE', 'OpenAI-compatible 响应缺少 choices[0].message.content');
    return content;
  }
}

export class AnthropicClaudeProvider extends RetryingProvider {
  readonly name = 'anthropic' as const;
  constructor(config: LlmConfig) { super(config, 'claude-3-5-sonnet-latest'); }

  protected async call(request: LlmRequest, signal: AbortSignal): Promise<string> {
    const base = (this.config.baseUrl ?? 'https://api.anthropic.com').replace(/\/$/, '');
    const json = await postJson(`${base}/v1/messages`, {
      'x-api-key': this.config.apiKey ?? '',
      'anthropic-version': '2023-06-01',
    }, {
      model: this.model,
      max_tokens: request.maxTokens ?? 1800,
      temperature: request.temperature ?? 0.2,
      ...(request.system ? { system: request.system } : {}),
      messages: [{ role: 'user', content: request.prompt }],
    }, signal);
    const content = (json as { content?: Array<{ text?: string }> }).content?.[0]?.text;
    if (typeof content !== 'string') throw new LlmError('BAD_PROVIDER_RESPONSE', 'Anthropic 响应缺少 content[0].text');
    return content;
  }
}

export class GoogleGeminiProvider extends RetryingProvider {
  readonly name = 'gemini' as const;
  constructor(config: LlmConfig) { super(config, 'gemini-2.0-flash'); }

  protected async call(request: LlmRequest, signal: AbortSignal): Promise<string> {
    const base = (this.config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
    const url = `${base}/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.config.apiKey ?? '')}`;
    const json = await postJson(url, {}, {
      contents: [{ parts: [{ text: request.prompt }] }],
      ...(request.system ? { systemInstruction: { parts: [{ text: request.system }] } } : {}),
      generationConfig: { temperature: request.temperature ?? 0.2, maxOutputTokens: request.maxTokens ?? 1800, responseMimeType: 'application/json' },
    }, signal);
    const parts = (json as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }).candidates?.[0]?.content?.parts;
    const content = parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!content) throw new LlmError('BAD_PROVIDER_RESPONSE', 'Gemini 响应缺少 candidates[0].content.parts');
    return content;
  }
}
