import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { KifuAdapterError } from './types';

const PRIVATE_V4 = new Set([
  '0.0.0.0', '10.0.0.0', '100.64.0.0', '127.0.0.0', '169.254.0.0',
  '172.16.0.0', '192.0.0.0', '192.0.2.0', '192.168.0.0',
  '198.18.0.0', '198.51.100.0', '203.0.113.0', '224.0.0.0', '240.0.0.0',
]);

function v4ToInt(ip: string): number | null {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
  return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
}

function ipv4InCidr(ip: string, base: string, bits: number): boolean {
  const a = v4ToInt(ip), b = v4ToInt(base);
  if (a === null || b === null) return false;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (a & mask) === (b & mask);
}

/** IPv4 / IPv6 私网、回环、链路本地、保留地址判定。 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const value = ip.trim().toLowerCase();
  const v = isIP(value);
  if (v === 4) {
    return [
      ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
      ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
      ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
      ['224.0.0.0', 4], ['240.0.0.0', 4],
    ].some(([base, bits]) => ipv4InCidr(value, base as string, bits as number));
  }
  if (v !== 6) return true; // 非 IP 交给 DNS 解析；这里按不安全处理

  // IPv4-mapped / IPv4-compatible
  const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateOrReservedIp(mapped[1]!);
  const mappedHex = value.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1]!, 16), lo = parseInt(mappedHex[2]!, 16);
    return isPrivateOrReservedIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  if (value === '::1' || value === '::') return true;
  if (/^fe[89ab][0-9a-f]:/.test(value)) return true; // fe80::/10
  if (/^f[cd][0-9a-f]{2}:/.test(value)) return true; // fc00::/7
  if (/^ff[0-9a-f]{2}:/.test(value)) return true; // multicast
  if (/^2001:db8:/.test(value)) return true; // documentation
  return false;
}

function isLiteralIp(host: string): boolean {
  return isIP(host) !== 0;
}

export interface SafeUrlOptions {
  /** 测试/自定义 fetch 时可关闭 DNS 解析；生产默认开启。 */
  resolveDns?: boolean;
}

/**
 * 校验远程 URL：协议、字面私网地址，以及 DNS 解析出的全部 IP。
 * 必须在请求前、每次重定向后调用。
 */
export async function assertSafeRemoteUrl(input: string | URL, options: SafeUrlOptions = {}): Promise<void> {
  let url: URL;
  try { url = input instanceof URL ? input : new URL(input); }
  catch { throw new KifuAdapterError('INVALID_URL', '无效的棋谱链接'); }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new KifuAdapterError('INVALID_URL', '仅支持 http 或 https 棋谱链接');
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) throw new KifuAdapterError('INVALID_URL', '链接缺少主机名');

  if (isLiteralIp(host)) {
    if (isPrivateOrReservedIp(host)) throw new KifuAdapterError('INVALID_URL', '不允许访问本机/局域网地址');
    return;
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new KifuAdapterError('INVALID_URL', '不允许访问本机/局域网地址');
  }
  if (options.resolveDns === false) return;

  let addresses: Array<{ address: string }>;
  try { addresses = await lookup(host, { all: true, verbatim: true }); }
  catch { throw new KifuAdapterError('FETCH_FAILED', `无法解析主机：${host}`); }
  if (addresses.length === 0) throw new KifuAdapterError('FETCH_FAILED', `无法解析主机：${host}`);
  for (const item of addresses) {
    if (isPrivateOrReservedIp(item.address)) {
      throw new KifuAdapterError('INVALID_URL', `域名解析到内网/保留地址：${item.address}`);
    }
  }
}

export { PRIVATE_V4 };
