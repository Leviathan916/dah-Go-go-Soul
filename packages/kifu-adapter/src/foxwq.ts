import { Game } from '@gosoul/core';
import { fetchPinnedText, type DnsLookupFn } from './ssrf-guard';
import { KifuAdapterError, type AdaptedKifuResult } from './types';

// 新分享页使用的公开棋谱接口（直接返回 JSON，chess 字段内是 SGF）
const FOX_CHESS_API = 'https://h5.foxwq.com/yehuDiamond/chessbook_local/YHWQFetchChess';
// 旧接口仅作历史对局兜底；部分新对局在旧接口会返回 FetchChessFromDB Failed。
const FOX_CHESS_API_LEGACY = 'https://happyapp.huanle.qq.com/cgi-bin/CommonMobileCGI/TXWQFetchChess';

export interface FoxShareParsed {
  chessid: string;
  desc?: string;
  title?: string;
  boardsize?: number;
}

export function parseFoxShareUrl(rawUrl: string): FoxShareParsed | null {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (!host.includes('foxwq.com') && !host.includes('weiqi.qq.com')) return null;
  const chessid = url.searchParams.get('chessid')?.trim();
  if (!chessid || !/^\d+$/.test(chessid)) return null;

  const desc = url.searchParams.get('desc')?.trim() || undefined;
  const title = url.searchParams.get('title')?.trim() || undefined;
  const bs = Number(url.searchParams.get('boardsize'));
  return {
    chessid,
    desc,
    title,
    boardsize: Number.isFinite(bs) && bs >= 5 && bs <= 19 ? bs : undefined,
  };
}

export interface FetchFoxOptions {
  signal?: AbortSignal;
  lookupFn?: DnsLookupFn;
  fetchTextImpl?: (url: string, body: string) => Promise<string>;
}

/**
 * 适配野狐分享链接（如 h5.foxwq.com/yehunewshare/?chessid=...）：
 * 调用野狐公开接口 TXWQFetchChess 获取 JSON 中的 `chess` SGF 字段，并经 @gosoul/core 校验。
 */
export async function fetchFoxKifu(rawUrl: string, options: FetchFoxOptions = {}): Promise<AdaptedKifuResult> {
  const parsed = parseFoxShareUrl(rawUrl);
  if (!parsed) {
    throw new KifuAdapterError('INVALID_URL', '未在野狐分享链接中找到有效的 chessid');
  }

  const body = `chessid=${encodeURIComponent(parsed.chessid)}`;
  let rawJson = '';
  let lastErr: unknown;

  const getUrl = `${FOX_CHESS_API}?chessid=${encodeURIComponent(parsed.chessid)}`;
  const attempts: Array<{ url: string; method: 'GET' | 'POST'; body?: string }> = options.fetchTextImpl
    ? [{ url: getUrl, method: 'GET' }]
    : [
        { url: getUrl, method: 'GET' },
        { url: FOX_CHESS_API_LEGACY, method: 'POST', body },
      ];
  for (const attempt of attempts) {
    try {
      const text = options.fetchTextImpl
        ? await options.fetchTextImpl(attempt.url, attempt.body ?? '')
        : await fetchPinnedText(attempt.url, {
            method: attempt.method,
            ...(attempt.body ? { body: attempt.body } : {}),
            signal: options.signal,
            lookupFn: options.lookupFn,
          });
      if (text) {
        // 新接口返回 JSON，{chess: SGF}；旧接口同样返回 JSON。
        try {
          const probe = JSON.parse(text) as { chess?: string; result?: number; resultstr?: string; msg?: string };
          if (typeof probe.chess === 'string' && probe.chess.trim().startsWith('(;')) { rawJson = text; break; }
          lastErr = new KifuAdapterError('INVALID_KIFU', probe.resultstr || probe.msg || '野狐接口未返回有效 SGF 棋谱');
        } catch {
          lastErr = new KifuAdapterError('UNSUPPORTED_FORMAT', '野狐接口返回非 JSON 数据');
        }
      }
    } catch (e) {
      lastErr = e;
      if (options.signal?.aborted) throw e;
    }
  }

  if (!rawJson) {
    throw lastErr instanceof KifuAdapterError
      ? lastErr
      : new KifuAdapterError('FETCH_FAILED', `野狐棋谱接口拉取失败：${lastErr instanceof Error ? lastErr.message : '未知错误'}`);
  }

  let json: { chess?: string; result?: number; ret?: number; msg?: string };
  try {
    json = JSON.parse(rawJson) as { chess?: string; result?: number; ret?: number; msg?: string };
  } catch {
    throw new KifuAdapterError('UNSUPPORTED_FORMAT', '野狐接口返回非 JSON 数据');
  }

  const sgf = typeof json.chess === 'string' ? json.chess.trim() : '';
  if (!sgf.startsWith('(;')) {
    throw new KifuAdapterError('INVALID_KIFU', json.msg || '野狐接口未返回有效 SGF 棋谱（可能已过期或无权限）');
  }

  const game = Game.fromSgf(sgf, { mode: 'lenient' });
  const snap = game.getSnapshot();
  const black = snap.info.playerBlack || '黑方';
  const white = snap.info.playerWhite || '白方';
  // SGF 的 PB/PW 才是可靠的黑白顺序；Fox 分享页的 desc 有时是「白 VS 黑」，不能拿来当 fallback。
  const title = parsed.title || snap.info.name || `${black} vs ${white}`;

  return {
    platform: 'fox',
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
