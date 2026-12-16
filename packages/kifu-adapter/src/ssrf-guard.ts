import { KifuAdapterError } from './types';

export interface DnsLookupResult {
  address: string;
  family: number;
}

export type DnsLookupFn = (hostname: string) => Promise<DnsLookupResult[]>;

export interface PinnedTarget {
  url: URL;
  pinnedAddress: string;
  pinnedFamily: 4 | 6;
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;
  if (ip.startsWith('::ffff:')) return isPrivateIpv4(ip.slice(7));
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return isPrivateIpv4(ip);
  if (ip === '::' || ip === '::1') return true;
  if (/^fe[89ab][0-9a-f]:/i.test(ip)) return true; // fe80::/10
  if (/^f[cd][0-9a-f]{2}:/i.test(ip)) return true; // fc00::/7 ULA
  if (/^ff[0-9a-f]{2}:/i.test(ip)) return true; // multicast
  return false;
}

async function defaultDnsLookup(hostname: string): Promise<DnsLookupResult[]> {
  const dns = await import('node:dns/promises');
  return dns.lookup(hostname, { all: true });
}

/**
 * 解析并锁定首个合法公网 IP（同时拒绝含任意内网/保留 IP 的解析结果），消除 DNS TOCTOU 窗口。
 */
export async function assertSafeRemoteUrl(
  rawUrl: string,
  lookupFn: DnsLookupFn = defaultDnsLookup,
): Promise<PinnedTarget> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new KifuAdapterError('INVALID_URL', '无效的 URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new KifuAdapterError('INVALID_URL', '仅支持 http 或 https 协议');
  }

  const host = url.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new KifuAdapterError('INVALID_URL', `禁止访问本地地址：${host}`);
  }

  const cleanHost = host.replace(/^\[|\]$/g, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(cleanHost) || cleanHost.includes(':')) {
    if (isPrivateOrReservedIp(cleanHost)) {
      throw new KifuAdapterError('INVALID_URL', `禁止访问内网或保留 IP：${cleanHost}`);
    }
    return { url, pinnedAddress: cleanHost, pinnedFamily: cleanHost.includes(':') ? 6 : 4 };
  }

  let records: DnsLookupResult[];
  try {
    records = await lookupFn(host);
  } catch {
    throw new KifuAdapterError('FETCH_FAILED', `域名解析失败：${host}`);
  }
  if (!records || records.length === 0) {
    throw new KifuAdapterError('FETCH_FAILED', `域名未返回有效 IP：${host}`);
  }
  // 只要求至少存在一个公网 IP，并把这个已验证 IP 固定下来用于连接。
  // 这样混合解析（例如代理环境的假 IPv6 + 公网 IPv4）仍可用，同时连接目标已被钉死，
  // 不会因为另一条私有记录发生 SSRF。
  const publicRecords = records.filter((rec) => !isPrivateOrReservedIp(rec.address));
  if (publicRecords.length === 0) {
    throw new KifuAdapterError('INVALID_URL', `域名解析到内网/保留地址：${host} -> ${records.map((r) => r.address).join(', ')}`);
  }
  const first = publicRecords[0]!;
  return {
    url,
    pinnedAddress: first.address,
    pinnedFamily: first.family === 6 || first.address.includes(':') ? 6 : 4,
  };
}

export interface PinnedFetchOptions {
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  method?: 'GET' | 'POST';
  body?: string;
  lookupFn?: DnsLookupFn;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/**
 * 彻底防 DNS Rebinding 的 HTTP(S) 拉取器：
 * 每次请求及重定向都先经 assertSafeRemoteUrl 锁定 IP，并通过自定义 lookup 直接连接该固定 IP（保留 TLS SNI）。
 */
export async function fetchPinnedText(rawUrl: string, options: PinnedFetchOptions = {}): Promise<string> {
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxRedirects = options.maxRedirects ?? 3;
  const http = await import('node:http');
  const https = await import('node:https');

  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (options.signal?.aborted) throw new KifuAdapterError('CANCELLED', '已取消');
    const { url, pinnedAddress, pinnedFamily } = await assertSafeRemoteUrl(currentUrl, options.lookupFn);

    const outcome = await new Promise<{ kind: 'redirect'; location: string } | { kind: 'body'; text: string }>((resolve, reject) => {
      const lib = url.protocol === 'https:' ? https : http;
      const req = lib.request(
        {
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port || undefined,
          path: `${url.pathname}${url.search}`,
          method: options.method ?? 'GET',
          ...(options.signal ? { signal: options.signal } : {}),
          headers: {
            'user-agent': 'GoSoul-KifuAdapter/0.4',
            accept: 'application/x-go-sgf, application/json, text/plain, text/html;q=0.9',
            ...(options.body ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(Buffer.byteLength(options.body)) } : {}),
            ...options.headers,
          },
          // 关键：直接返回已校验的固定 IP，彻底消除解析与连接之间的 TOCTOU
          lookup: ((_h: string, opts: { all?: boolean }, cb: (err: Error | null, addr: string | Array<{ address: string; family: number }>, fam?: number) => void) => {
            if (opts?.all) cb(null, [{ address: pinnedAddress, family: pinnedFamily }]);
            else cb(null, pinnedAddress, pinnedFamily);
          }) as never,
          ...(url.protocol === 'https:' ? { servername: url.hostname } : {}),
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.resume();
            resolve({ kind: 'redirect', location: new URL(res.headers.location, url).toString() });
            return;
          }
          if (status < 200 || status >= 300) {
            res.resume();
            reject(new KifuAdapterError('FETCH_FAILED', `拉取失败：HTTP ${status} (${url.toString()})`));
            return;
          }
          const chunks: Buffer[] = [];
          let total = 0;
          res.on('data', (chunk: Buffer) => {
            total += chunk.length;
            if (total > maxBytes) {
              req.destroy();
              reject(new KifuAdapterError('FETCH_FAILED', `响应体超过上限（${Math.round(maxBytes / 1024 / 1024)}MB）`));
              return;
            }
            chunks.push(chunk);
          });
          res.on('end', () => resolve({ kind: 'body', text: Buffer.concat(chunks).toString('utf8') }));
          res.on('error', (err) => reject(new KifuAdapterError('FETCH_FAILED', err.message)));
        },
      );
      const onAbort = () => req.destroy();
      options.signal?.addEventListener('abort', onAbort, { once: true });
      req.on('close', () => options.signal?.removeEventListener('abort', onAbort));
      req.setTimeout(timeoutMs, () => {
        req.destroy();
        reject(new KifuAdapterError('FETCH_FAILED', `请求超时（${timeoutMs}ms）`));
      });
      req.on('error', (err) => {
        if (err instanceof KifuAdapterError) reject(err);
        else if (options.signal?.aborted || (err as { name?: string }).name === 'AbortError') reject(new KifuAdapterError('CANCELLED', '已取消'));
        else reject(new KifuAdapterError('FETCH_FAILED', `网络请求失败：${err.message}`));
      });
      if (options.body) req.write(options.body);
      req.end();
    });

    if (outcome.kind === 'body') return outcome.text;
    currentUrl = outcome.location;
  }

  throw new KifuAdapterError('FETCH_FAILED', `重定向次数超过上限（${maxRedirects} 次）`);
}
