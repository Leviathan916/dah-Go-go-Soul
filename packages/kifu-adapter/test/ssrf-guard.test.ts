import assert from 'node:assert/strict';
import test from 'node:test';
import { assertSafeRemoteUrl, isPrivateOrReservedIp } from '../src/ssrf-guard';
import { KifuAdapterError } from '../src/types';

test('ssrf guard: private and reserved IP ranges', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.1.1', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1']) {
    assert.equal(isPrivateOrReservedIp(ip), true, ip);
  }
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
  assert.equal(isPrivateOrReservedIp('2001:4860:4860::8888'), false);
});

test('ssrf guard: literal private URLs are rejected before DNS', async () => {
  await assert.rejects(
    () => assertSafeRemoteUrl('http://127.0.0.1:3080/rpc'),
    (err: unknown) => err instanceof KifuAdapterError && err.code === 'INVALID_URL',
  );
  await assert.rejects(
    () => assertSafeRemoteUrl('http://[::ffff:192.168.0.1]/x'),
    (err: unknown) => err instanceof KifuAdapterError && err.code === 'INVALID_URL',
  );
  await assert.doesNotReject(() => assertSafeRemoteUrl('https://online-go.com/game/1', { resolveDns: false }));
});
