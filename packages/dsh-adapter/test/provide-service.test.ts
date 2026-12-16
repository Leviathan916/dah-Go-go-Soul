import test from 'node:test';
import assert from 'node:assert/strict';

import { provideService, type CordisLikeContext } from '../src/index';

function fakeContext(kind: 'effect' | 'event' | 'both') {
  const cleanups: Array<() => void> = [];
  const handlers: Array<() => void> = [];
  const ctx = {
    provide() {},
    set() { return () => {}; },
    effect(callback: () => () => void) {
      if (kind === 'event') return;
      cleanups.push(callback());
      return () => {};
    },
    on(event: string, listener: () => void) {
      if (kind === 'effect') return;
      if (event === 'dispose') handlers.push(listener);
    },
  } as unknown as CordisLikeContext & { effect: unknown };
  const dispose = () => { for (const fn of cleanups) fn(); for (const fn of handlers) fn(); };
  return { ctx, dispose };
}

for (const kind of ['effect', 'event', 'both'] as const) {
  test(`provideService: ${kind} 路径下只清理一次`, async () => {
    let count = 0;
    const { ctx, dispose } = fakeContext(kind);
    provideService(ctx, 'demo', { value: 1 }, async () => { count += 1; });
    dispose();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(count, 1);
  });
}
