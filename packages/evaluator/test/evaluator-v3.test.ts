import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  HumanSlManager,
  KataGoHumanSlBackend,
  type KataGoProcessControl,
} from '../src/index';
import { createNodeHumanSlManager } from '../src/node';

describe('@gosoul/evaluator v3 browser-safe Human SL & Node entrypoint', () => {
  it('blocks loading when requireMemoryCheck=true and no getFreeMemMb is provided', async () => {
    const backend = new KataGoHumanSlBackend({
      async startWithModel() {},
      async stop() {},
      isRunningWithModel: () => false,
    });
    const mgr = new HumanSlManager(backend, {
      modelPath: '/models/human.bin.gz',
      mobileMode: true,
    });
    const res = await mgr.loadOnDemand();
    assert.deepEqual(res, { allowed: false, reason: 'memory-check-unavailable' });
  });

  it('KataGoHumanSlBackend tracks model load/unload lifecycle cleanly', async () => {
    let runningModel: string | null = null;
    const control: KataGoProcessControl = {
      async startWithModel(p) { runningModel = p; },
      async stop() { runningModel = null; },
      isRunningWithModel: (p) => runningModel === p,
    };
    const backend = new KataGoHumanSlBackend(control);
    const mgr = createNodeHumanSlManager(backend, {
      modelPath: '/models/human.bin.gz',
      mobileMode: true,
      minFreeMemMb: 1, // ensure test environment passes unless truly <1MB
    });

    const loaded = await mgr.loadOnDemand();
    assert.deepEqual(loaded, { allowed: true });
    assert.equal(mgr.isLoaded, true);
    assert.equal(runningModel, '/models/human.bin.gz');

    await mgr.releaseAfterUse();
    assert.equal(mgr.isLoaded, false);
    assert.equal(runningModel, null);
  });
});
