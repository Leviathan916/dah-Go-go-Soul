import { Game } from '@gosoul/core';
import { extractSgfFromHtml, gibToSgf, jsonMovesToSgf, ngfToSgf, type GenericKifuJson } from './converters';
import { KifuAdapterError, type AdaptedKifuResult, type KifuPlatformId } from './types';
import { fetchPinnedText } from './ssrf-guard';
import { fetchFoxKifu, parseFoxShareUrl } from './foxwq';

function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h === '0:0:0:0:0:0:0:1') return true;
  if (/^f[cd][0-9a-f]{2}:/i.test(h) || /^fe[89ab][0-9a-f]:/i.test(h)) return true;
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]), b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
  }
  return false;
}

function assertPublicHttpUrl(url: URL): void {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new KifuAdapterError('INVALID_URL', '仅支持 http 或 https 棋谱链接');
  }
  if (isPrivateHost(url.hostname)) {
    throw new KifuAdapterError('INVALID_URL', '不允许访问本机/局域网地址');
  }
}

export interface ResolvedKifuTarget {
  platform: KifuPlatformId;
  fetchUrl: string;
}

/**
 * 识别各平台棋谱链接并重写为可直接拉取的 API / 原始地址。
 */
export function resolveKifuUrl(rawUrl: string): ResolvedKifuTarget {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new KifuAdapterError('INVALID_URL', '请输入有效的 http(s) 棋谱链接');
  }
  assertPublicHttpUrl(url);

  const host = url.hostname.toLowerCase();
  const pathname = url.pathname;

  // 1. OGS (online-go.com/game/<id>)
  if (host.includes('online-go.com')) {
    const m = pathname.match(/\/(?:game|review)\/(\d+)/);
    if (m) {
      return {
        platform: 'ogs',
        fetchUrl: `https://online-go.com/api/v1/games/${m[1]}/sgf`,
      };
    }
  }

  // 2. 野狐 / FoxWQ
  if (host.includes('foxwq.com') || host.includes('weiqi.qq.com')) {
    return { platform: 'fox', fetchUrl: url.toString() };
  }

  // 3. 弈客围棋 / 星阵 / 101weiqi
  if (host.includes('yikeweiqi.com') || host.includes('golaxy.cn') || host.includes('101weiqi.com')) {
    return { platform: 'yike', fetchUrl: url.toString() };
  }

  // 4. KGS
  if (host.includes('gokgs.com')) {
    return { platform: 'kgs', fetchUrl: url.toString() };
  }

  // 5. 直链后缀
  if (/\.gib$/i.test(pathname)) return { platform: 'gib', fetchUrl: url.toString() };
  if (/\.ngf$/i.test(pathname)) return { platform: 'ngf', fetchUrl: url.toString() };
  if (/\.sgf$/i.test(pathname)) return { platform: 'direct-sgf', fetchUrl: url.toString() };

  return { platform: 'generic-share', fetchUrl: url.toString() };
}

/**
 * 将拉取到的文本内容（SGF / GIB / NGF / 分享页 HTML / JSON）统一转换为标准 SGF。
 */
export function normalizeToSgf(rawText: string, platformHint: KifuPlatformId): string {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new KifuAdapterError('INVALID_KIFU', '远程返回内容为空');
  }

  // 1. 直接就是 SGF
  if (trimmed.startsWith('(;')) {
    return trimmed;
  }

  // 2. GIB 格式
  if (platformHint === 'gib' || /^\\HS|GAMEBLACKNAME=|STO\s+\d+/m.test(trimmed)) {
    return gibToSgf(trimmed);
  }

  // 3. NGF 格式
  if (platformHint === 'ngf' || /^PM\d{4}[BW][A-Za-z]{2}/m.test(trimmed)) {
    return ngfToSgf(trimmed);
  }

  // 4. JSON 格式（平台 API）
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as GenericKifuJson & { sgf?: string; data?: GenericKifuJson & { sgf?: string } };
      const sgf = parsed.sgf ?? parsed.data?.sgf;
      if (typeof sgf === 'string' && sgf.trim().startsWith('(;')) {
        return sgf.trim();
      }
      const payload = parsed.data && Array.isArray(parsed.data.moves) ? parsed.data : parsed;
      if (Array.isArray(payload.moves)) {
        return jsonMovesToSgf(payload);
      }
    } catch (e) {
      if (e instanceof KifuAdapterError) throw e;
    }
  }

  // 5. 分享页 HTML 内嵌 SGF
  const embedded = extractSgfFromHtml(trimmed);
  if (embedded) {
    return embedded;
  }

  if (/<html/i.test(trimmed) && /(login|登录|captcha|验证)/i.test(trimmed)) {
    throw new KifuAdapterError('LOGIN_REQUIRED', '该平台链接需要登录或人机验证，无法直接抓取；请在该平台导出 SGF/GIB 后使用「本地 SGF」导入。');
  }

  throw new KifuAdapterError('UNSUPPORTED_FORMAT', '未能从该链接识别到有效的 SGF / GIB / NGF 或内嵌棋谱数据');
}

export interface AdaptKifuOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * 拉取多平台棋谱链接，转换为标准 SGF 并用 @gosoul/core 校验棋谱树合法性。
 */
export async function fetchAndAdaptKifu(rawUrl: string, options: AdaptKifuOptions = {}): Promise<AdaptedKifuResult> {
  // 野狐 h5 分享页：走公开 TXWQFetchChess 接口，而不是抓 SPA HTML。
  if (!options.fetchImpl && parseFoxShareUrl(rawUrl)) {
    return fetchFoxKifu(rawUrl, { signal: options.signal });
  }
  const { platform, fetchUrl } = resolveKifuUrl(rawUrl);
  let rawText: string;
  try {
    if (!options.fetchImpl) {
      // 生产路径：DNS 解析 + 锁定公网 IP + 自定义 lookup 直连，防 DNS rebinding。
      rawText = await fetchPinnedText(fetchUrl, {
        timeoutMs: options.timeoutMs ?? 15_000,
        maxBytes: 5 * 1024 * 1024,
        maxRedirects: 3,
        ...(options.signal ? { signal: options.signal } : {}),
      });
    } else {
      // 测试/自定义 fetch 路径：保留 mock，仍做字面地址与重定向协议校验。
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);
      const abortExternal = () => controller.abort();
      options.signal?.addEventListener('abort', abortExternal, { once: true });
      try {
        let target = new URL(fetchUrl);
        let resp: Response | undefined;
        for (let hop = 0; hop < 4; hop++) {
          assertPublicHttpUrl(target);
          resp = await options.fetchImpl(target, {
            signal: controller.signal,
            redirect: 'manual',
            headers: {
              'user-agent': 'GoSoul-KifuAdapter/0.4',
              accept: 'application/x-go-sgf, application/json, text/plain, text/html;q=0.9',
            },
          });
          if ([301, 302, 303, 307, 308].includes(resp.status)) {
            const location = resp.headers.get('location');
            if (!location) throw new KifuAdapterError('FETCH_FAILED', '重定向缺少 Location');
            target = new URL(location, target);
            continue;
          }
          break;
        }
        if (!resp || !resp.ok) {
          throw new KifuAdapterError('FETCH_FAILED', `拉取失败：HTTP ${resp?.status ?? 0} (${fetchUrl})`);
        }
        rawText = await resp.text();
        if (rawText.length > 5 * 1024 * 1024) throw new KifuAdapterError('FETCH_FAILED', '棋谱内容超过 5MB 上限');
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', abortExternal);
      }
    }
  } catch (e) {
    if (options.signal?.aborted) throw new KifuAdapterError('CANCELLED', '已取消棋谱链接拉取');
    if (e instanceof KifuAdapterError) throw e;
    if ((e as { name?: string })?.name === 'AbortError') throw new KifuAdapterError('CANCELLED', '已取消棋谱链接拉取');
    throw new KifuAdapterError('FETCH_FAILED', `网络请求失败：${e instanceof Error ? e.message : String(e)}`);
  }

  const sgf = normalizeToSgf(rawText, platform);
  const game = Game.fromSgf(sgf, { mode: 'lenient' });
  const snap = game.getSnapshot();
  const black = snap.info.playerBlack || '黑方';
  const white = snap.info.playerWhite || '白方';
  const title = snap.info.name || `${black} vs ${white}`;

  return {
    platform,
    sourceUrl: rawUrl.trim(),
    title,
    sgf: game.toSgf(),
    metadata: {
      black,
      white,
      rankBlack: snap.info.rankBlack || undefined,
      rankWhite: snap.info.rankWhite || undefined,
      result: snap.info.result || undefined,
      komi: snap.info.komi,
      rules: snap.info.rules,
      date: snap.info.date || undefined,
      moveCount: Math.max(0, snap.line.length - 1),
    },
  };
}
