import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Game } from '@gosoul/core';
import { createMemoryTransport } from '@gosoul/dsh-adapter';
import { createGoCoachTools } from '@gosoul/coach';
import { createGoRpcHost, GoRpcClient } from '../src/index';
import { GameLibrary } from '../src/library';
import { mkEngine } from '../../engine/test/helpers';

const SGF = '(;GM[1]SZ[19]KM[7.5]RU[Chinese]PB[甲]PW[乙];B[pd];W[dd];B[pq])';

test('rpc: library save/list/load/delete', async () => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'gosoul-library-rpc-'));
  const game = Game.create({ komi: 7.5, rules: 'chinese' });
  const engine = mkEngine();
  await engine.start();
  const coach = createGoCoachTools({ game, engine });
  const host = createGoRpcHost({ game, engine, coach, library: new GameLibrary({ dir }) });
  const client = new GoRpcClient(createMemoryTransport(host));
  try {
    const saved = await client.call<{ id: string; name: string; moveCount: number }>('librarySave', { name: '测试', sgf: SGF, source: 'review' });
    assert.equal(saved.name, '测试');
    const listed = await client.call<{ entries: Array<{ id: string }> }>('libraryList');
    assert.equal(listed.entries[0]!.id, saved.id);
    const renamed = await client.call<{ name: string }>('libraryRename', { id: saved.id, name: '新昵称' });
    assert.equal(renamed.name, '新昵称');
    const listedAfterRename = await client.call<{ entries: Array<{ name: string }> }>('libraryList');
    assert.equal(listedAfterRename.entries[0]!.name, '新昵称');
    const loaded = await client.call<{ sgf: string }>('libraryLoad', { id: saved.id });
    assert.equal(loaded.sgf, SGF);
    await client.call('libraryDelete', { id: saved.id });
    assert.equal((await client.call<{ entries: unknown[] }>('libraryList')).entries.length, 0);
  } finally { client.close(); host.close(); await engine.stop(); await fs.rm(dir, { recursive: true, force: true }); }
});

test('rpc: imported games default to Chinese 7.5 komi while preserving handicap and review rules', async () => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'gosoul-library-rules-'));
  const game = Game.create({ komi: 7.5, rules: 'chinese' });
  const engine = mkEngine();
  await engine.start();
  const coach = createGoCoachTools({ game, engine });
  const host = createGoRpcHost({ game, engine, coach, library: new GameLibrary({ dir }) });
  const client = new GoRpcClient(createMemoryTransport(host));
  try {
    // 明确 RU[Japanese] + KM[0] 保留为日本规则 + 让先 0 目（不再强制改中国 7.5）
    const jpImport = '(;GM[1]SZ[19]KM[0]RU[Japanese]PB[我想静静了]PW[潜伏];B[pd];W[dd])';
    const savedImport = await client.call<{ id: string }>('librarySave', { name: '野狐导入', sgf: jpImport, source: 'import' });
    const openedImport = await client.call<{ snapshot: { info: { rules: string; komi: number; ruleResolution?: { handicapKind?: string } } } }>('libraryOpen', { id: savedImport.id });
    assert.equal(openedImport.snapshot.info.rules, 'japanese');
    assert.equal(openedImport.snapshot.info.komi, 0);
    assert.equal(openedImport.snapshot.info.ruleResolution?.handicapKind, 'sen');

    // RU[Korean] 导入：底层 japanese，UI 展示 korean，导出保留 RU[Korean]
    const krImport = '(;GM[1]SZ[19]RU[Korean]PB[甲]PW[乙];B[pd];W[dd])';
    const savedKr = await client.call<{ id: string }>('librarySave', { name: '韩国导入', sgf: krImport, source: 'import' });
    const openedKr = await client.call<{ snapshot: { info: { rules: string; komi: number; ruleResolution?: { displayRule?: string } } } }>('libraryOpen', { id: savedKr.id });
    assert.equal(openedKr.snapshot.info.rules, 'japanese');
    assert.equal(openedKr.snapshot.info.komi, 6.5);
    assert.equal(openedKr.snapshot.info.ruleResolution?.displayRule, 'korean');
    const exportedKr = await client.call<{ sgf: string }>('exportSgf');
    assert.match(exportedKr.sgf, /RU\[Korean\]/);

    // HA[2] + AB + KM[0] + PL[W]
    const hcImport = '(;GM[1]SZ[19]HA[2]KM[0]RU[Japanese]AB[pd][dp]PL[W];W[dd])';
    const savedHc = await client.call<{ id: string }>('librarySave', { name: '让二子导入', sgf: hcImport, source: 'import' });
    const openedHc = await client.call<{ snapshot: { info: { rules: string; komi: number; handicap: number }; nextPlayer: string } }>('libraryOpen', { id: savedHc.id });
    assert.equal(openedHc.snapshot.info.rules, 'japanese');
    assert.equal(openedHc.snapshot.info.komi, 0);
    assert.equal(openedHc.snapshot.info.handicap, 2);
    assert.equal(openedHc.snapshot.nextPlayer, 'W');

    // review 棋谱保留原始规则与贴目
    const jpReview = '(;GM[1]SZ[19]KM[6.5]RU[Japanese]PB[A]PW[B];B[pd];W[dd])';
    const savedReview = await client.call<{ id: string }>('librarySave', { name: '日韩复盘', sgf: jpReview, source: 'review' });
    const openedReview = await client.call<{ snapshot: { info: { rules: string; komi: number } } }>('libraryOpen', { id: savedReview.id });
    assert.equal(openedReview.snapshot.info.rules, 'japanese');
    assert.equal(openedReview.snapshot.info.komi, 6.5);

    // 手动设置 5.5 贴目后切规则不被覆盖
    const customKomi = await client.call<{ info: { komi: number; ruleResolution?: { manualKomi?: boolean } } }>('setInfo', { komi: 5.5, manualKomi: true });
    assert.equal(customKomi.info.komi, 5.5);
    assert.equal(customKomi.info.ruleResolution?.manualKomi, true);
    const switchedRule = await client.call<{ info: { rules: string; komi: number; ruleResolution?: { manualKomi?: boolean } } }>('setInfo', { rules: 'chinese' });
    assert.equal(switchedRule.info.rules, 'chinese');
    assert.equal(switchedRule.info.komi, 5.5);
    assert.equal(switchedRule.info.ruleResolution?.manualKomi, true);
  } finally { client.close(); host.close(); await engine.stop(); await fs.rm(dir, { recursive: true, force: true }); }
});
