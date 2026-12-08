import type { LlmProvider, LlmRequest, LlmResponse } from './types';
import { LlmError } from './types';

export type MockHandler = (request: LlmRequest, attempt: number) => unknown | Promise<unknown>;

/** 测试/离线用；不访问网络。 */
export class MockProvider implements LlmProvider {
  readonly name = 'mock' as const;
  readonly model: string;
  readonly calls: LlmRequest[] = [];
  private handler: MockHandler;

  constructor(handler: MockHandler = () => ({ ok: true }), model = 'mock-model') {
    this.handler = handler;
    this.model = model;
  }

  setHandler(handler: MockHandler): void { this.handler = handler; }

  async completeStructured<T>(request: LlmRequest, validate: (raw: unknown) => T): Promise<LlmResponse<T>> {
    this.calls.push(request);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const raw = await this.handler(request, attempt);
        const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return { value: validate(parsed), raw: text, provider: 'mock', model: this.model, attempts: attempt + 1 };
      } catch (e) {
        if (attempt === 1) throw e instanceof LlmError ? e : new LlmError('MOCK_FAILED', e instanceof Error ? e.message : String(e), attempt + 1);
      }
    }
    throw new LlmError('MOCK_FAILED', 'unreachable');
  }
}
