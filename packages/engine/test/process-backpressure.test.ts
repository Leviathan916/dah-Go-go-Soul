import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { KataGoProcess } from '../src/process';

test('process.write treats stdin backpressure as accepted, not as a failed write', () => {
  const child = new EventEmitter() as EventEmitter & Record<string, unknown>;
  child.stdin = { writable: true, write: () => false, on: () => {} };
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => {};
  const proc = new KataGoProcess(
    { executable: 'fake', args: [], cwd: undefined, env: undefined },
    (() => child) as never,
  );
  proc.start();
  assert.equal(proc.write('{"id":"q1"}'), true, 'buffered write is accepted');
  child.emit('close', 0, null);
});
