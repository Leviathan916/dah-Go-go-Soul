// 纯前端演示：用确定性的“假 KataGo”数据驱动工作台，证明 UI 层不依赖任何引擎。
import { Game, pointToGtp, type Candidate, type Evaluation, type GameNode, type Point } from '@dsh-go/go-core';
import { GoWorkbench, type Mode, type WorkbenchHost } from '@dsh-go/go-board-ui';

const MOVES = 'pd dd pq dp qf nc qh cn fq fp gp eq go er hq dn jd id jc ic ie kc'.split(' ');
const sgf = '(;GM[1]FF[4]SZ[19]KM[6.5]RU[Japanese]PB[示例·黑]PW[示例·白]BR[7d]WR[7d]RE[W+R]DT[2026-12-07]\n' +
  'C[这是演示棋谱，评估数据由 demo 里的假引擎生成（第 9 手黑棋被故意设成恶手）。\n切换上方三种模式试试：复盘看曲线，研究模式可以落子，打谱模式猜下一手。]\n' +
  MOVES.slice(0, 5).map((m, i) => `;${i % 2 ? 'W' : 'B'}[${m}]${i === 1 ? 'C[白棋 4-4 小目，常见开局]TR[dd]' : ''}`).join('') +
  '(' + MOVES.slice(5).map((m, i) => `;${(i + 5) % 2 ? 'W' : 'B'}[${m}]`).join('') + ')' +
  '(;W[oc];B[qh];W[cn]C[另一个变化：白 O17 挂角])\n)';

const game = Game.fromSgf(sgf);

const lead = (n: number) => 1.5 + (n >= 9 ? -7 : 0) + (n >= 16 ? 4 : 0) + Math.sin(n / 2) * 0.6;
function fakeEval(node: GameNode): Evaluation {
  const pos = game.positionAt(node);
  const n = pos.moveNumber, toPlay = pos.next, s = toPlay === 'B' ? 1 : -1, L = lead(n);
  const near = pos.last?.point ?? { x: 9, y: 9 };
  const free: Point[] = [];
  for (let r = 1; r < 9 && free.length < 6; r++)
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const p = { x: near.x + dx * 2, y: near.y + dy * 2 };
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || p.x < 0 || p.y < 0 || p.x > 18 || p.y > 18 || pos.cells[p.y * 19 + p.x] || free.length >= 6) continue;
      free.push(p);
    }
  const candidates: Candidate[] = free.map((move, k) => {
    const sl = L - s * (k * 0.9 + (k > 3 ? 3 : 0));
    return { move, gtp: pointToGtp(move, { w: 19, h: 19 }), order: k, visits: Math.round(300 / (k + 1.3) ** 1.6), winrate: 1 / (1 + Math.exp(-sl / 6)),
      scoreLead: sl, prior: 0.3 / (k + 1), pv: [move, ...free.slice(k + 1, k + 4)] };
  });
  const ownership = Array.from({ length: 361 }, (_, i) => Math.max(-1, Math.min(1, ((i % 19) < 9 ? 0.75 : -0.75) + L / 40 + Math.sin(i) * 0.15)));
  return {
    turn: n, toPlay, visits: 300, winrate: 1 / (1 + Math.exp(-L / 6)), scoreLead: L, candidates, ownership, isFinal: true,
    size: { w: 19, h: 19 },
    metadata: {
      perspective: 'BLACK', scoreUnit: 'points', winrateUnit: 'fraction',
      rules: 'chinese', komi: 6.5, isFinal: true, visits: 300, analyzedAt: Date.now(),
    },
  };
}

const host: WorkbenchHost = {
  requestAnalysis({ nodeId }) {
    const node = game.getNode(nodeId);
    if (node) setTimeout(() => { if (game.getNode(nodeId)) game.evalCache.set(nodeId, fakeEval(node)); }, 120);
  },
  requestReview() {
    game.lineThrough().forEach((n, i) => setTimeout(() => game.evalCache.set(n.id, fakeEval(n)), i * 25));
  },
};

const el = document.getElementById('app')!;
let wb = new GoWorkbench({ container: el, game, host, mode: 'review' });
(window as unknown as { wb: GoWorkbench; setMode(m: Mode): void }).wb = wb;
(window as unknown as { setMode(m: Mode): void }).setMode = (m) => wb.setMode(m);
game.goToMove(12);
host.requestReview!();
