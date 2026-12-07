import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { Game, pointToSgf } from '@dsh-go/go-core';
import { createNodeHttpHandler, createHttpTransport, type GoRpcEvent } from '@dsh-go/dsh-adapter';
import { createGoCoachTools } from '@dsh-go/go-coach-bridge';
import { createGoRpcHost, GoRpcClient } from '../src/index';
import { mkEngine, until } from '../../katago-service/test/helpers';

const sgf = (n: number): string => '(;GM[1]SZ[19]KM[7.5]RU[Chinese]' +
  Array.from({ length: n }, (_, i) => `;${i % 2 ? 'W' : 'B'}[${pointToSgf({ x: i % 10, y: 2 * Math.floor(i / 10) + 1 })}]`).join('') + ')';

test('HTTP transport: POST requests and long-poll events work against a real http server', async () => {
  const game = Game.fromSgf(sgf(6));
  const engine = mkEngine();
  await engine.start();
  const coach = createGoCoachTools({ game, engine });
  const host = createGoRpcHost({ game, engine, coach });
  const handler = createNodeHttpHandler(host, { path: '/rpc', pollTimeoutMs: 300 });
  const server = createServer((req, res) => { void handler(req, res).then((handled) => { if (!handled) { res.statusCode = 404; res.end(); } }); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const client = new GoRpcClient(createHttpTransport({ endpoint: `http://127.0.0.1:${port}/rpc`, pollMs: 20 }));

  try {
    const initial = await client.call<{ snapshot: { moveNumber: number } }>('snapshot');
    assert.equal(initial.snapshot.moveNumber, 0);

    const events: GoRpcEvent[] = [];
    client.subscribe((event) => events.push(event));
    const line = game.getSnapshot().line;
    await client.call('navigate', { nodeId: line[4]!.id });
    await until(() => events.some((event) => event.type === 'snapshot'), 3000);

    const sync = await client.sync();
    assert.equal(sync.sgf, game.toSgf());
    assert.equal(sync.snapshot.moveNumber, 4);
    assert.ok(events.some((event) => event.type === 'snapshot' && event.seq > 0));
  } finally {
    client.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    host.close();
    await engine.stop();
  }
});
