import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, pointToSgf } from '@gosoul/core';
import { createMemoryTransport, type GoRpcEvent } from '@gosoul/dsh-adapter';
import { createGoCoachTools } from '@gosoul/coach';
import { createGoRpcHost, GoRpcClient, GoRpcClientError, type AnalyzeResult, type SyncPayload } from '../src/index';
import { mkEngine, until } from '../../engine/test/helpers';

const sgf = (n: number): string => '(;GM[1]SZ[19]KM[7.5]RU[Chinese]PB[甲]PW[乙]' +
  Array.from({ length: n }, (_, i) => `;${i % 2 ? 'W' : 'B'}[${pointToSgf({ x: i % 10, y: 2 * Math.floor(i / 10) + 1 })}]`).join('') + ')';

async function setup(moves = 12) {
  const game = Game.fromSgf(sgf(moves));
  const engine = mkEngine();
  await engine.start();
  const coach = createGoCoachTools({ game, engine });
  const host = createGoRpcHost({ game, engine, coach });
  const transport = createMemoryTransport(host);
  const client = new GoRpcClient(transport);
  return { game, engine, coach, host, client, transport };
}

test('rpc: snapshot / navigate / play / export, with authoritative state on the host', async () => {
  const { game, engine, host, client } = await setup();
  try {
    const initial = await client.call<{ snapshot: { moveNumber: number }; analysisRevision: number }>('snapshot');
    assert.equal(initial.snapshot.moveNumber, 0);
    assert.equal(initial.analysisRevision, game.analysisRevision);

    const line = game.getSnapshot().line;
    const target = line[5]!.id;
    const moved = await client.call<{ snapshot: { moveNumber: number } }>('navigate', { nodeId: target });
    assert.equal(moved.snapshot.moveNumber, 5);
    assert.equal(game.current.id, target, 'host Game is the only writer');

    const exported = await client.call<{ sgf: string }>('exportSgf');
    assert.equal(exported.sgf, game.toSgf());

    const occupied = line[5]!.move!.point!;
    await assert.rejects(
      client.call('play', { point: occupied }),
      (error: unknown) => error instanceof GoRpcClientError && error.code === 'INVALID_MOVE',
    );
  } finally {
    client.close(); host.close(); await engine.stop();
  }
});

test('rpc: analyze writes the cache once, carries nodeId + analysisRevision, and emits evaluation', async () => {
  const { game, engine, host, client } = await setup();
  const events: GoRpcEvent[] = [];
  client.subscribe((event) => events.push(event));
  try {
    const nodeId = game.getSnapshot().line[4]!.id;
    const result = await client.call<AnalyzeResult>('analyze', { nodeId, maxVisits: 30, includeOwnership: true });
    assert.equal(result.nodeId, nodeId);
    assert.equal(result.analysisRevision, game.analysisRevision);
    assert.ok(result.evaluation.turn >= 0);
    assert.equal(game.evalCache.has(nodeId), true);

    const evalEvent = events.find((event) => event.type === 'evaluation');
    assert.ok(evalEvent, 'evaluation event emitted');
    const payload = evalEvent!.payload as { nodeId: string; analysisRevision: number; docEpoch?: number; persisted: boolean };
    assert.equal(payload.nodeId, nodeId);
    assert.equal(payload.analysisRevision, result.analysisRevision);
    assert.equal(payload.persisted, true);
    assert.equal(typeof payload.docEpoch, 'number');
    assert.ok(events.some((event) => event.type === 'snapshot'), 'snapshot event emitted after cache write');
  } finally {
    client.close(); host.close(); await engine.stop();
  }
});

test('rpc: cancel propagates to the engine and prevents a late cache write', async () => {
  const { game, engine, host, client } = await setup();
  const nodeId = game.getSnapshot().line[2]!.id;
  try {
    const controller = new AbortController();
    const promise = client.call<AnalyzeResult>('analyze', { nodeId, maxVisits: 1_000_000 }, { signal: controller.signal });
    setTimeout(() => controller.abort(), 30);
    await assert.rejects(promise, (error: unknown) => error instanceof GoRpcClientError && error.code === 'CANCELLED');
    await until(() => engine.queue.inFlight === 0, 2000);
    assert.equal(game.evalCache.has(nodeId), false, 'cancelled analysis must not write the cache');
  } finally {
    client.close(); host.close(); await engine.stop();
  }
});

test('rpc: setInfo persists player names and result for SGF export', async () => {
  const { game, engine, host, client } = await setup();
  try {
    const result = await client.call<{ info: { playerBlack: string; playerWhite: string; result: string } }>('setInfo', {
      playerBlack: '柯洁', playerWhite: '李东方', result: 'B+R',
    });
    assert.equal(result.info.playerBlack, '柯洁');
    assert.equal(result.info.playerWhite, '李东方');
    assert.equal(result.info.result, 'B+R');
    const exported = await client.call<{ sgf: string }>('exportSgf');
    assert.match(exported.sgf, /PB\[柯洁\]/);
    assert.match(exported.sgf, /RE\[B\+R\]/);
    assert.equal(game.info.playerBlack, '柯洁');
  } finally { client.close(); host.close(); await engine.stop(); }
});

test('rpc: promoteVariation makes the selected child the main line', async () => {
  const { engine } = await setup();
  const game = Game.fromSgf('(;GM[1]SZ[19](;B[pd];W[dd])(;B[dp];W[pq]))');
  const coach = createGoCoachTools({ game, engine });
  const host = createGoRpcHost({ game, engine, coach });
  const client = new GoRpcClient(createMemoryTransport(host));
  try {
    const branch = game.getSnapshot().tree.children[1]!;
    const res = await client.call<{ snapshot: { tree: { children: Array<{ id: string }> } } }>('promoteVariation', { nodeId: branch.id });
    assert.equal(res.snapshot.tree.children[0]!.id, branch.id);
    assert.equal(game.getSnapshot().tree.children[0]!.id, branch.id);
  } finally { client.close(); host.close(); await engine.stop(); }
});

test('rpc: duplicate request ids are rejected', async () => {
  const { engine, host, transport } = await setup();
  try {
    const first = await transport.call({ requestId: 'dup-1', type: 'snapshot' });
    assert.equal(first.ok, true);
    const second = await transport.call({ requestId: 'dup-1', type: 'snapshot' });
    assert.equal(second.ok, false);
    assert.equal(second.error!.code, 'DUPLICATE_REQUEST');
  } finally {
    host.close(); await engine.stop();
  }
});

test('rpc: reconnect sync restores sgf, snapshot, evaluation cache and event sequence', async () => {
  const { game, engine, host, client } = await setup();
  try {
    const nodeId = game.getSnapshot().line[3]!.id;
    await client.call<AnalyzeResult>('analyze', { nodeId, maxVisits: 20 });

    const reconnect = new GoRpcClient(createMemoryTransport(host));
    const sync = await reconnect.sync();
    assert.equal(sync.sgf, game.toSgf());
    assert.equal(sync.snapshot.moveNumber, game.getSnapshot().moveNumber);
    assert.ok(sync.seq > 0);
    const cached = sync.evaluations.find((entry) => entry.nodeId === nodeId);
    assert.ok(cached, 'evaluation cache is part of the sync payload');
    assert.equal(cached!.analysisRevision, game.analysisRevision);
    assert.equal(cached!.evaluation.turn, 3);
    reconnect.close();
  } finally {
    client.close(); host.close(); await engine.stop();
  }
});

test('rpc: loadSgf replaces the authoritative game; review streams progress and returns key moves', async () => {
  const { game, engine, host, client } = await setup(24);
  const events: GoRpcEvent[] = [];
  client.subscribe((event) => events.push(event));
  try {
    const loaded = await client.call<{ snapshot: { moveNumber: number } }>('loadSgf', { sgf: sgf(4), mode: 'strict' });
    assert.equal(loaded.snapshot.moveNumber, 0);
    assert.equal(game.lineThrough().length, 5);

    const review = await client.call<{ keyMoves: unknown[] }>('review', { quickVisits: 10, deepVisits: 60, keyMoves: 2 });
    assert.ok(Array.isArray(review.keyMoves));
    assert.ok(events.some((event) => event.type === 'reviewProgress'), 'review progress events');
    assert.ok(events.some((event) => event.type === 'reviewDone'));
  } finally {
    client.close(); host.close(); await engine.stop();
  }
});
