import test from 'node:test';
import assert from 'node:assert/strict';
import { MockProvider, OpenAICompatibleProvider, LlmError, parseLlmConfig, createLlmProvider, loadLlmConfig } from '../src/index';

test('MockProvider: retries once and validates structured output', async () => {
  let n = 0;
  const p = new MockProvider(() => {
    n++;
    if (n === 1) throw new Error('temporary');
    return { ok: true, value: 7 };
  });
  const res = await p.completeStructured({ prompt: 'x' }, (raw) => {
    assert.deepEqual(raw, { ok: true, value: 7 });
    return (raw as { value: number }).value;
  });
  assert.equal(res.value, 7);
  assert.equal(res.attempts, 2);
});

test('OpenAICompatibleProvider: parses JSON and retries malformed content', async () => {
  let calls = 0;
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    calls++;
    const content = calls === 1 ? 'not json' : '{"answer":"ok"}';
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try {
    const p = new OpenAICompatibleProvider({ provider: 'openai', baseUrl: 'http://fake', model: 'm', apiKey: 'k', timeoutMs: 1000 });
    const res = await p.completeStructured({ prompt: 'x' }, (raw) => (raw as { answer: string }).answer);
    assert.equal(res.value, 'ok');
    assert.equal(calls, 2);
  } finally { globalThis.fetch = oldFetch; }
});

test('OpenAICompatibleProvider: timeout yields LlmError', async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Promise<Response>(() => {})) as typeof fetch;
  try {
    const p = new OpenAICompatibleProvider({ provider: 'openai', baseUrl: 'http://fake', model: 'm', apiKey: 'k', timeoutMs: 20 });
    await assert.rejects(() => p.completeStructured({ prompt: 'x' }, (raw) => raw), (e: unknown) => e instanceof LlmError && e.code === 'TIMEOUT');
  } finally { globalThis.fetch = oldFetch; }
});

test('config: invalid provider rejected, mock config creates provider', () => {
  assert.equal(parseLlmConfig({ provider: 'nope' }), null);
  const cfg = parseLlmConfig({ provider: 'mock', model: 'm' });
  assert.ok(cfg);
  assert.ok(createLlmProvider(cfg));
  assert.equal(createLlmProvider(null), null);
});

test('config: environment variables override/stand in for llm.json', () => {
  const old = { ...process.env };
  process.env.GOSOUL_LLM_PROVIDER = 'mock';
  process.env.GOSOUL_LLM_MODEL = 'env-model';
  try {
    const cfg = loadLlmConfig('/nonexistent/llm.json');
    assert.equal(cfg?.provider, 'mock');
    assert.equal(cfg?.model, 'env-model');
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in old)) delete process.env[k];
    for (const [k, v] of Object.entries(old)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});
