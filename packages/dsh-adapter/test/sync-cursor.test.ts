import test from 'node:test';
import assert from 'node:assert/strict';
import { createHttpTransport } from '../src/rpc';

test('opt-in transport waits for successful sync, then starts at its cursor', async () => {
  const urls: string[] = [];
  const transport = createHttpTransport({ endpoint: '/rpc', startAfterSync: true,
    fetchImpl: async (url, init) => {
      urls.push(String(url));
      if (init?.method === 'POST') return Response.json({ok: urls.length > 1, payload: {seq: 490}});
      return Response.json({events:[{seq:491}]});
    },
  });
  try {
    const done = new Promise<number>((resolve) => transport.subscribe(e => { transport.close!(); resolve(e.seq); }));
    await transport.call({requestId:'a',type:'sync'});
    assert.deepEqual(urls, ['/rpc']);
    await transport.call({requestId:'b',type:'sync'});
    assert.equal(await done, 491);
    assert.deepEqual(urls, ['/rpc','/rpc','/rpc?since=490']);
  } finally { transport.close!(); }
});
