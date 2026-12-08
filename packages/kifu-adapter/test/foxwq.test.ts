import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchFoxKifu, parseFoxShareUrl } from '../src/foxwq';

test('parseFoxShareUrl extracts chessid and desc from yehunewshare URL', () => {
  const url = 'https://h5.foxwq.com/yehunewshare/?chessid=1796551545030054767&title=&desc=%E7%8E%8B%E6%B4%AA%E6%B1%B6[6%E6%AE%B5]%20VS%20%E6%B7%B1%E6%B5%B7%E5%88%A9%E7%BB%B4%E5%9D%A6[6%E6%AE%B5]&catelog=1&boardsize=19';
  const parsed = parseFoxShareUrl(url);
  assert.ok(parsed);
  assert.equal(parsed.chessid, '1796551545030054767');
  assert.equal(parsed.desc, '白方乙[6段] VS 黑方甲[6段]');
  assert.equal(parsed.boardsize, 19);
});

test('fetchFoxKifu parses TXWQFetchChess JSON chess field into validated SGF', async () => {
  const url = 'https://h5.foxwq.com/yehunewshare/?chessid=1796551545030054767&boardsize=19';
  const adapted = await fetchFoxKifu(url, {
    fetchTextImpl: async (endpoint, body) => {
      assert.match(endpoint, /YHWQFetchChess\?chessid=1796551545030054767/);
      assert.equal(body, '');
      return JSON.stringify({
        chess: '(;GM[1]FF[4]SZ[19]PB[黑方甲]BR[6段]PW[白方乙]WR[6段]RE[B+R]KM[3.75];B[pd];W[dp])',
      });
    },
  });
  assert.equal(adapted.platform, 'fox');
  assert.equal(adapted.metadata.black, '黑方甲');
  assert.equal(adapted.metadata.white, '白方乙');
  assert.equal(adapted.metadata.result, 'B+R');
  // Fox 分享页 desc 可能是「白 VS 黑」；标题必须优先用 SGF 的 PB/PW。
  assert.equal(adapted.title, '黑方甲 vs 白方乙');
  assert.equal(adapted.metadata.moveCount, 2);
});
