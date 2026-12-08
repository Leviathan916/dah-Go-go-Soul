import assert from 'node:assert/strict';
import test from 'node:test';
import { KifuAdapterError } from '../src/types';
import { assertSafeRemoteUrl, isPrivateOrReservedIp } from '../src/ssrf-guard';

test('isPrivateOrReservedIp detects IPv4, IPv6 ULA, link-local, and mapped addresses', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.8'), true);
  assert.equal(isPrivateOrReservedIp('172.16.5.1'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1'), true);
  assert.equal(isPrivateOrReservedIp('fd00::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
  // Android 代理 TUN 的 fake-IP 段：不拦截，否则整个外网不可用。
  assert.equal(isPrivateOrReservedIp('198.18.0.107'), false);
  assert.equal(isPrivateOrReservedIp('104.21.10.20'), false);
});

test('assertSafeRemoteUrl blocks private DNS IPs and pins valid public IP', async () => {
  await assert.rejects(
    () => assertSafeRemoteUrl('https://rebind.evil.test/kifu.sgf', async () => [{ address: '127.0.0.1', family: 4 }]),
    (err: unknown) => err instanceof KifuAdapterError && err.code === 'INVALID_URL',
  );

  await assert.rejects(
    () => assertSafeRemoteUrl('https://metadata.evil.test/sgf', async () => [{ address: '169.254.169.254', family: 4 }]),
    (err: unknown) => err instanceof KifuAdapterError && err.code === 'INVALID_URL',
  );

  const pinned = await assertSafeRemoteUrl('https://online-go.com/api/v1/games/1/sgf', async () => [{ address: '104.21.10.20', family: 4 }]);
  assert.equal(pinned.url.hostname, 'online-go.com');
  assert.equal(pinned.pinnedAddress, '104.21.10.20');
  assert.equal(pinned.pinnedFamily, 4);

  // 代理环境常见混合解析：私有 IPv6 + 公网 IPv4，应钉住公网 IPv4。
  const mixed = await assertSafeRemoteUrl('https://example.com/', async () => [
    { address: 'fc00::c', family: 6 },
    { address: '198.18.0.107', family: 4 },
  ]);
  assert.equal(mixed.pinnedAddress, '198.18.0.107');
  assert.equal(mixed.pinnedFamily, 4);
});
