import test from 'node:test';
import assert from 'node:assert/strict';

import { mkEngine } from '../../katago-service/test/helpers';
import { startGosoulServer, HEALTH_PATH, LEGACY_RPC_PATH, RPC_PATH } from '../src/server';

const config = {
  katago: { executable: process.execPath, modelPath: 'model.bin.gz', configPath: 'analysis.cfg' },
  game: { sgf: '(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[pd];W[dd])', komi: 7.5 },
};

async function post(url: string, body: unknown, token?: string) {
  return fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

test('service-server: 健康检查公开，RPC 需要 token，新路径与旧路径都可用', async () => {
  const engine = mkEngine();
  await engine.start();
  const server = await startGosoulServer({ config, token: 'test-token', engine });
  try {
    const health = await fetch(`${server.url}${HEALTH_PATH}`);
    assert.equal(health.status, 200);
    const healthBody = await health.json() as { ok: boolean; state: string };
    assert.equal(healthBody.ok, true);
    assert.equal(healthBody.state, 'ready');

    const denied = await post(`${server.url}${RPC_PATH}`, { requestId: 'a', type: 'snapshot' });
    assert.equal(denied.status, 401);

    const ok = await post(`${server.url}${RPC_PATH}`, { requestId: 'b', type: 'snapshot' }, 'test-token');
    assert.equal(ok.status, 200);
    const body = await ok.json() as { ok: boolean; payload: { snapshot: { info: { komi: number } } } };
    assert.equal(body.ok, true);
    assert.equal(body.payload.snapshot.info.komi, 7.5);

    const engineStatus = await post(`${server.url}${RPC_PATH}`, { requestId: 'c', type: 'engineStatus' }, 'test-token');
    const status = await engineStatus.json() as { payload: { state: string } };
    assert.equal(status.payload.state, 'ready');

    const legacy = await post(`${server.url}${LEGACY_RPC_PATH}`, { requestId: 'd', type: 'snapshot' }, 'test-token');
    assert.equal(legacy.status, 200);
  } finally {
    await server.close();
  }
  assert.equal(engine.state, 'stopped');
});

test('service-server: 配置缺失时明确报错，不启动半个服务', async () => {
  await assert.rejects(
    () => startGosoulServer({ config: { katago: {} }, token: 't' }),
    /配置不完整/,
  );
});
