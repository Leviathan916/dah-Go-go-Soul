#!/usr/bin/env node
// 假的 `katago analysis`：按 Analysis Engine 的 JSON-lines 协议收发，用于无引擎环境下的测试。
// 局面评估是确定性的：第 9 手(黑)造成 -7.5 目的恶手，第 20 手(白)造成 +6 目的恶手。
// 环境变量：MOCK_START_DELAY_MS, MOCK_MS_PER_VISIT, MOCK_CRASH_ONCE_FILE, MOCK_CRASH_ALWAYS,
//          MOCK_HANG_ONCE_FILE, MOCK_PARTIAL_BAD(返回畸形响应)
import readline from 'node:readline';
import fs from 'node:fs';

const argv = process.argv.slice(2);
const args = argv.slice(argv.indexOf('analysis') + 1);
const overrides = {};
const oi = args.indexOf('-override-config');
if (oi >= 0) for (const kv of String(args[oi + 1]).split(',')) { const [k, ...v] = kv.split('='); overrides[k] = v.join('='); }
const reportAs = overrides.reportAnalysisWinratesAs ?? 'SIDETOMOVE';
const E = process.env;
const msPerVisit = Number(E.MOCK_MS_PER_VISIT ?? 0.05);
const COLS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ';
const CANDS = ['Q16', 'D4', 'D16', 'Q4', 'K10', 'C10', 'R10', 'K3', 'K17', 'J10'];

const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const valid = (p, s) => { const m = /^([A-HJ-Z])(\d{1,2})$/.exec(p); return !!m && COLS.indexOf(m[1]) < s.w && Number(m[2]) >= 1 && Number(m[2]) <= s.h; };
const leadBlack = (t) => 1.5 + (t >= 9 ? -7.5 : 0) + (t >= 20 ? 6 : 0);
const active = new Map(); // queryId -> timers
let crashedThisRun = false;

function analyzeTurn(q, size, t, visits, partial) {
  const moves = q.moves ?? [];
  const occ = new Set((q.initialStones ?? []).map(([, p]) => String(p).toUpperCase()));
  for (let i = 0; i < t; i++) occ.add(String(moves[i][1]).toUpperCase());
  const toPlay = t === 0 ? (q.initialPlayer ?? 'B') : (moves[t - 1][0] === 'B' ? 'W' : 'B');
  const leadB = leadBlack(t), sgn = toPlay === 'B' ? 1 : -1;
  const free = CANDS.filter((p) => valid(p, size) && !occ.has(p));
  const rep = reportAs === 'BLACK' ? 1 : reportAs === 'WHITE' ? -1 : sgn;
  const wrB = (lead) => 1 / (1 + Math.exp(-lead / 6));
  const wr = (lead) => (rep > 0 ? wrB(lead) : 1 - wrB(lead));
  const v = partial ? Math.floor(visits / 2) : visits;
  const moveInfos = free.slice(0, 4).map((m, k) => {
    const lead = leadB - sgn * 0.8 * k;
    const pv = [m, ...free.filter((x) => x !== m).slice(0, Math.min(3, (q.analysisPVLen ?? 4) - 1))];
    return { move: m, visits: Math.max(1, Math.floor(v / (k + 1))), winrate: wr(lead), scoreMean: rep * lead, scoreLead: rep * lead,
      scoreSelfplay: rep * lead, scoreStdev: 20, prior: 0.3 / (k + 1), lcb: wr(lead) - 0.01, utility: 0, order: k, pv };
  });
  const res = { id: q.id, isDuringSearch: !!partial, turnNumber: t, moveInfos,
    rootInfo: { currentPlayer: toPlay, visits: v, winrate: wr(leadB), scoreLead: rep * leadB, scoreSelfplay: rep * leadB, utility: 0 } };
  if (q.includeOwnership) {
    res.ownership = [];
    for (let y = 0; y < size.h; y++) for (let x = 0; x < size.w; x++) res.ownership.push(rep * Math.max(-1, Math.min(1, (x < size.w / 2 ? 0.6 : -0.6) + leadB / 40)));
  }
  if (E.MOCK_PARTIAL_BAD) delete res.rootInfo;
  return res;
}

function handleQuery(q) {
  if (E.MOCK_CRASH_ALWAYS) process.exit(137);
  if (E.MOCK_CRASH_ONCE_FILE && !fs.existsSync(E.MOCK_CRASH_ONCE_FILE)) { fs.writeFileSync(E.MOCK_CRASH_ONCE_FILE, '1'); process.exit(137); }
  const size = { w: q.boardXSize ?? 19, h: q.boardYSize ?? q.boardXSize ?? 19 };
  const moves = q.moves ?? [];
  const occ = new Set((q.initialStones ?? []).map(([, p]) => String(p).toUpperCase()));
  for (let i = 0; i < moves.length; i++) {
    const P = String(moves[i][1]).toUpperCase();
    if (P === 'PASS') continue;
    if (!valid(P, size) || occ.has(P)) return out({ id: q.id, error: `Illegal move ${i + 1}: ${moves[i][1]}`, field: 'moves' });
    occ.add(P);
  }
  const turns = q.analyzeTurns ?? [moves.length];
  const visits = q.maxVisits ?? 100;
  const per = Math.min(2000, visits * msPerVisit);
  const timers = [];
  turns.forEach((t, j) => {
    if (q.reportDuringSearchEvery) timers.push(setTimeout(() => out(analyzeTurn(q, size, t, visits, true)), per * (j + 0.5)));
    timers.push(setTimeout(() => {
      out(analyzeTurn(q, size, t, visits, false));
      if (j === turns.length - 1) active.delete(q.id);
    }, per * (j + 1)));
  });
  active.set(q.id, timers);
}

function stopQuery(id) { for (const t of active.get(id) ?? []) clearTimeout(t); active.delete(id); }

setTimeout(() => {
  process.stderr.write('mock: KataGo v1.15.3-mock\nmock: Started, ready to begin handling requests\n');
  const hang = E.MOCK_HANG_ONCE_FILE && !fs.existsSync(E.MOCK_HANG_ONCE_FILE);
  if (hang) fs.writeFileSync(E.MOCK_HANG_ONCE_FILE, '1');
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    if (hang) return; // 假死：读了不回
    let q; try { q = JSON.parse(line); } catch { return out({ error: 'Could not parse query', field: 'query' }); }
    switch (q.action) {
      case 'query_version': return out({ id: q.id, action: 'query_version', git_hash: 'mockhash', version: '1.15.3-mock' });
      case 'terminate': stopQuery(q.terminateId); return out({ id: q.id, action: 'terminate', terminateId: q.terminateId });
      case 'terminate_all': for (const id of [...active.keys()]) stopQuery(id); return out({ id: q.id, action: 'terminate_all' });
      case 'clear_cache': return out({ id: q.id, action: 'clear_cache' });
      default: return handleQuery(q);
    }
  });
  rl.on('close', () => { for (const id of [...active.keys()]) stopQuery(id); process.exit(0); }); // stdin EOF：与真 KataGo 一样退出
}, Number(E.MOCK_START_DELAY_MS ?? 30));
