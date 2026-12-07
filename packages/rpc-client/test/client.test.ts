import test from 'node:test';
import assert from 'node:assert/strict';

import { mkEngine } from '../../katago-service/test/helpers';
import { startGosoulServer } from '../../service-server/src/server';
import { GosoulRpcError, createGosoulClient } from '../src/index';

test('rpc-client: 对 standalone 服务完成 sync / engineStatus / 事件订阅', async () => {
  const engine = mkEngine();
  await engine.start();
  const server = await startGosoulServer({
    config: {
      katago: { executable: process.execPath, modelPath: 'm.bin.gz', configPath: 'analysis.cfg' },
      game: { sgf: '(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[pd])' },
    },
    token: 'tkn',
    engine,
  });
  const client = createGosoulClient({ endpoint: `${server.url}/api/gosoul/rpc`, token: 'tkn', pollMs: 20 });
  try {
    const sync = await client.call<{ snapshot: { info: { komi: number } }; engine: { state: string } }>('sync', { sinceSeq: 0 });
    assert.equal(sync.snapshot.info.komi, 7.5);
    assert.equal(sync.engine.state, 'ready');

    const events: string[] = [];
    client.subscribe((event) => events.push(event.type));
    await client.call('setInfo', { komi: 8.5 });
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && !events.includes('snapshot')) await new Promise((r) => setTimeout(r, 20));
    assert.ok(events.includes('snapshot'));
  } finally {
    client.close();
    await server.close();
  }
});

test('rpc-client: 错误与未授权都抛结构化错误', async () => {
  const engine = mkEngine();
  await engine.start();
  const server = await startGosoulServer({
    config: { katago: { executable: process.execPath, modelPath: 'm', configPath: 'c' } },
    token: 'right',
    engine,
  });
  const client = createGosoulClient({ endpoint: `${server.url}/api/gosoul/rpc`, token: 'wrong' });
  try {
    await assert.rejects(() => client.call('snapshot'), (error: unknown) => error instanceof GosoulRpcError && error.code === 'HTTP_ERROR');
  } finally {
    client.close();
    await server.close();
  }
});
