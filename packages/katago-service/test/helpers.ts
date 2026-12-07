import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rmSync } from 'node:fs';
import type { Move, PositionSpec } from '@dsh-go/go-core';
import { KataGoEngine, type KataGoConfig } from '../src/index';

export const MOCK = fileURLToPath(new URL('./fixtures/mock-katago.mjs', import.meta.url));

export function mkEngine(cfg: Partial<KataGoConfig> = {}, env: Record<string, string> = {}): KataGoEngine {
  return new KataGoEngine({
    executable: process.execPath, prefixArgs: [MOCK], modelPath: 'model.bin.gz', configPath: 'analysis.cfg',
    healthCheckIntervalMs: 0, restartBackoffMs: 10, startupTimeoutMs: 10_000, gracefulStopMs: 1_000, env, ...cfg,
  });
}

/** n 手互不重叠的着法（黑先，交替） */
export function spec(n: number, extra: Partial<PositionSpec> = {}): PositionSpec {
  const moves: Move[] = [];
  for (let i = 0; i < n; i++) moves.push({ color: i % 2 ? 'W' : 'B', point: { x: i % 10, y: 2 * Math.floor(i / 10) + 1 } });
  return { size: { w: 19, h: 19 }, komi: 7.5, rules: 'Chinese', initialStones: [], initialPlayer: 'B', moves,
    nodeIds: ['root', ...moves.map((_, i) => `m${i + 1}`)], ...extra };
}

export function tmpFlag(name: string): string {
  const p = join(tmpdir(), `dsh-go-${process.pid}-${name}-${Date.now()}`);
  rmSync(p, { force: true });
  return p;
}
export const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
export const close = (a: number, b: number, eps = 1e-9): boolean => Math.abs(a - b) < eps;
export async function until(cond: () => boolean, ms = 4000): Promise<void> {
  const t0 = Date.now();
  while (!cond()) { if (Date.now() - t0 > ms) throw new Error('until(): timeout'); await new Promise((r) => setTimeout(r, 15)); }
}
