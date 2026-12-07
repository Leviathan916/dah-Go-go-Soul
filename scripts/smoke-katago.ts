/**
 * 真实 KataGo 冒烟测试（需要你本机的 KataGo；本仓库的 CI 用 mock，不会运行它）：
 *
 *   KATAGO_BIN=/path/katago KATAGO_MODEL=/path/model.bin.gz KATAGO_CFG=/path/analysis.cfg \
 *     node --import tsx scripts/smoke-katago.ts
 *
 * 可选：KATAGO_PREFIX_ARGS='["--wsl"]'（包装启动）、KATAGO_VISITS=100。
 * 它会：启动引擎 → 健康检查 → 分析开局与一手之后 → 取消一个长查询 → 优雅退出，并检查字段口径。
 */
import { Game, SUPPORTED_GO_RULES, pointToGtp, toKataGoRules } from '@dsh-go/go-core';
import { KataGoEngine, isCancelled } from '@dsh-go/katago-service';

const { KATAGO_BIN, KATAGO_MODEL, KATAGO_CFG } = process.env;
if (!KATAGO_BIN || !KATAGO_MODEL || !KATAGO_CFG) {
  console.error('请设置 KATAGO_BIN / KATAGO_MODEL / KATAGO_CFG');
  process.exit(2);
}
const visits = Number(process.env.KATAGO_VISITS ?? 100);
const engine = new KataGoEngine({
  executable: KATAGO_BIN, modelPath: KATAGO_MODEL, configPath: KATAGO_CFG,
  prefixArgs: process.env.KATAGO_PREFIX_ARGS ? JSON.parse(process.env.KATAGO_PREFIX_ARGS) : [],
});
engine.on('log', (l, m) => console.log(`[engine:${l}]`, m));
const ok = (cond: boolean, msg: string) => { console.log(cond ? '  ✓' : '  ✗', msg); if (!cond) process.exitCode = 1; };

try {
  console.log('starting…');
  await engine.start();
  console.log('health:', await engine.health());

  const g = Game.fromSgf('(;GM[1]SZ[19]KM[7.5]RU[Chinese];B[pd];W[dd];B[pq])');
  const spec = g.exportLine();
  const start = await engine.analyze({ ...spec, moves: [] , nodeIds: [spec.nodeIds[0]!] }, { maxVisits: visits, includeOwnership: true });
  ok(start.candidates.length > 0, `opening: ${start.candidates.length} candidates, top = ${start.candidates[0]?.gtp}`);
  ok(Math.abs(start.winrate - 0.5) < 0.25, `opening winrate ≈ 0.5 (got ${start.winrate.toFixed(3)}, Black perspective)`);
  ok(start.ownership?.length === 361, 'ownership has 361 entries');

  const after = await engine.analyzeTurns(spec, [0, 1, 2, 3], { maxVisits: visits });
  ok(after.length === 4 && after.every((e, i) => e.turn === i), 'analyzeTurns returns turns 0..3 in order');
  console.log('  winrates (Black):', after.map((e) => e.winrate.toFixed(3)).join(' '), ' leads:', after.map((e) => e.scoreLead.toFixed(1)).join(' '));
  ok(after[1]!.toPlay === 'W', 'toPlay after 1 move is White');
  ok(after[3]!.candidates[0]!.pv.length >= 1, `PV present: ${after[3]!.candidates[0]!.pv.map((p) => pointToGtp(p, spec.size)).join(' ')}`);

  // 部分结果 → 最终结果
  let partials = 0;
  const streamed = await engine.analyze(spec, {
    maxVisits: 200, reportDuringSearchEvery: 0.1,
    onPartial: (ev) => { partials++; ok(ev.isFinal === false, 'partial result has isFinal=false'); },
  });
  ok(partials > 0, `partial results streamed (${partials})`);
  ok(streamed.isFinal === true, 'final result has isFinal=true');

  // 规则一致性：本地结构化规则映射出的名字，真实 KataGo 必须能接受
  for (const entry of SUPPORTED_GO_RULES) {
    const name = toKataGoRules(entry.rules);
    try {
      const r = await engine.analyze({ ...spec, moves: [], rules: name, nodeIds: [spec.nodeIds[0]!] }, { maxVisits: Math.min(visits, 50) });
      ok(r.candidates.length > 0, `rules ${name}: accepted by real KataGo`);
    } catch (e) {
      ok(false, `rules ${name}: ${(e as Error).message}`);
    }
  }

  const ac = new AbortController();
  const long = engine.analyze(spec, { maxVisits: 1_000_000, signal: ac.signal }).then(() => 'finished', (e) => (isCancelled(e) ? 'cancelled' : `error ${e}`));
  setTimeout(() => ac.abort(), 200);
  ok((await long) === 'cancelled', 'long query cancelled via AbortSignal');
  ok((await engine.analyze(spec, { maxVisits: 20 })).turn === 3, 'engine still usable after cancel');

  // 黑白视角：同一局面用 reportAs=WHITE 再跑一次，归一化后应与 BLACK 一致
  const mainPid = engine.pid;
  await engine.stop();
  ok(engine.state === 'stopped', `main engine stopped cleanly (pid ${mainPid ?? '-'})`);
  const whiteEngine = new KataGoEngine({
    executable: KATAGO_BIN, modelPath: KATAGO_MODEL, configPath: KATAGO_CFG,
    prefixArgs: process.env.KATAGO_PREFIX_ARGS ? JSON.parse(process.env.KATAGO_PREFIX_ARGS) : [],
    reportAs: 'WHITE',
  });
  try {
    await whiteEngine.start();
    const whiteOpening = await whiteEngine.analyze({ ...spec, moves: [], nodeIds: [spec.nodeIds[0]!] }, { maxVisits: visits });
    ok(Math.abs(whiteOpening.winrate - start.winrate) < 0.08,
      `reportAs=WHITE normalises to the same Black winrate (${whiteOpening.winrate.toFixed(3)} vs ${start.winrate.toFixed(3)})`);
  } finally {
    const whitePid = whiteEngine.pid;
    await whiteEngine.stop();
    ok(whiteEngine.state === 'stopped', `white-perspective engine stopped cleanly (pid ${whitePid ?? '-'})`);
  }
} finally {
  const pid = engine.pid;
  await engine.stop();
  ok(engine.state === 'stopped', `stopped cleanly (pid ${pid ?? '-'})`);
}
console.log(process.exitCode ? 'SMOKE FAILED' : 'SMOKE OK');
