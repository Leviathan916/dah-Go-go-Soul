import assert from 'node:assert/strict';
import test from 'node:test';
import {
  KifuAdapterError,
  extractSgfFromHtml,
  fetchAndAdaptKifu,
  gibToSgf,
  jsonMovesToSgf,
  ngfToSgf,
  resolveKifuUrl,
} from '../src/index';

test('resolveKifuUrl maps OGS game URL to public SGF endpoint', () => {
  const res = resolveKifuUrl('https://online-go.com/game/12345678');
  assert.equal(res.platform, 'ogs');
  assert.equal(res.fetchUrl, 'https://online-go.com/api/v1/games/12345678/sgf');
});

test('resolveKifuUrl rejects localhost/private targets', () => {
  for (const url of ['http://127.0.0.1:3080/x.sgf', 'http://localhost/x', 'http://192.168.1.2/x', 'http://[::1]/x']) {
    assert.throws(() => resolveKifuUrl(url), (err: unknown) => err instanceof KifuAdapterError && err.code === 'INVALID_URL');
  }
});

test('gibToSgf converts Fox/Tygem GIB format to valid SGF', () => {
  const gib = `\\HS
\\[GAMEBLACKNAME=柯洁(9p)\\]
\\[GAMEWHITENAME=申真谞(9p)\\]
\\[GAMERESULT=B+R\\]
\\[GAMEGONGJE=75\\]
STO 0 1 1 15 3
STO 0 2 2 3 3
`;
  const sgf = gibToSgf(gib);
  assert.ok(sgf.includes('PB[柯洁]'));
  assert.ok(sgf.includes('PW[申真谞]'));
  assert.ok(sgf.includes('RE[B+R]'));
  assert.ok(sgf.includes(';B[pd];W[dd]'));
});

test('ngfToSgf converts NGF format to valid SGF', () => {
  const ngf = [
    'Header',
    '19',
    'WhitePlayer 9d',
    'BlackPlayer 9d',
    'Venue',
    '2026-12-08',
    'Handicap 0',
    '7.5',
    'Time',
    'Rule',
    'B+R',
    'PM0001BPD',
    'PM0002WDD',
  ].join('\n');
  const sgf = ngfToSgf(ngf);
  assert.ok(sgf.includes('PB[BlackPlayer]'));
  assert.ok(sgf.includes('PW[WhitePlayer]'));
  assert.ok(sgf.includes(';B[pd];W[dd]'));
});

test('jsonMovesToSgf and extractSgfFromHtml convert platform share payloads', () => {
  const sgf = jsonMovesToSgf({
    blackName: '黑方甲',
    whiteName: '白方乙',
    rankBlack: '6段',
    rankWhite: '6段',
    result: 'B+R',
    komi: 7.5,
    moves: [{ color: 'B', gtp: 'Q16' }, { color: 'W', gtp: 'D4' }],
  });
  assert.ok(sgf.includes('PB[黑方甲]'));
  assert.ok(sgf.includes(';B[pd];W[dp]'));

  const html = `<html><script>window.__KIFU__ = "(;GM[1]FF[4]SZ[19]PB[A]PW[B];B[pd];W[dp])";</script></html>`;
  const extracted = extractSgfFromHtml(html);
  assert.equal(extracted, '(;GM[1]FF[4]SZ[19]PB[A]PW[B];B[pd];W[dp])');
});

test('fetchAndAdaptKifu aborts an in-flight import', async () => {
  const controller = new AbortController();
  const pending = fetchAndAdaptKifu('https://online-go.com/game/999', {
    signal: controller.signal,
    fetchImpl: ((_input: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        reject(err);
      }, { once: true });
    })) as typeof fetch,
  });
  controller.abort();
  await assert.rejects(pending, (err: unknown) => err instanceof KifuAdapterError && err.code === 'CANCELLED');
});

test('fetchAndAdaptKifu adapts OGS response and rejects login walls', async () => {
  const adapted = await fetchAndAdaptKifu('https://online-go.com/game/999', {
    fetchImpl: (async () => new Response('(;GM[1]FF[4]SZ[19]PB[Alpha]PW[Beta]RE[W+2.5];B[pd];W[dp])', { status: 200 })) as typeof fetch,
  });
  assert.equal(adapted.platform, 'ogs');
  assert.equal(adapted.metadata.black, 'Alpha');
  assert.equal(adapted.metadata.white, 'Beta');
  assert.equal(adapted.metadata.moveCount, 2);

  await assert.rejects(
    () => fetchAndAdaptKifu('https://www.foxwq.com/share/123', {
      fetchImpl: (async () => new Response('<html><body>请先登录账号</body></html>', { status: 200 })) as typeof fetch,
    }),
    (err: unknown) => err instanceof KifuAdapterError && err.code === 'LOGIN_REQUIRED',
  );
});
