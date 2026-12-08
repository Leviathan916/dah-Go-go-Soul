import { renderBoardSvg, type BoardViewState } from '@gosoul/board-ui';
import type { Point } from '@gosoul/core';
import {
  BUILTIN_COLLECTIONS,
  TsumegoSession,
  createInitialTrainingProfile,
  formatRank,
  loadBuiltinTsumegoProblems,
  parseTsumegoSgfCollection,
  recordAttempt,
  selectNextProblem,
  type TsumegoProblem,
  type UserTrainingProfile,
} from '@gosoul/tsumego';
import { THEME_TOKENS, glassCard, miniButton, primaryButton, subCard } from './ui-theme';

export interface TsumegoPageProps {
  React: typeof import('react');
  h: typeof import('react').createElement;
}

const PROFILE_KEY = 'gosoul.tsumegoProfile';

function loadProfile(): UserTrainingProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (raw) return JSON.parse(raw) as UserTrainingProfile;
  } catch { /* 忽略 */ }
  return createInitialTrainingProfile(-12);
}

function saveProfile(p: UserTrainingProfile): void {
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); } catch { /* 忽略 */ }
}

export function TsumegoPage(props: TsumegoPageProps) {
  const { React, h } = props;
  const [problems, setProblems] = React.useState<TsumegoProblem[]>(() => loadBuiltinTsumegoProblems());
  const [collectionId, setCollectionId] = React.useState<string>('all');
  const [profile, setProfile] = React.useState<UserTrainingProfile>(loadProfile);
  const [session, setSession] = React.useState<TsumegoSession>(() => {
    const initProblems = loadBuiltinTsumegoProblems();
    const initProfile = loadProfile();
    const first = selectNextProblem(initProblems, initProfile) ?? initProblems[0]!;
    return new TsumegoSession(first);
  });
  const [, setTick] = React.useState(0);
  const [hintPt, setHintPt] = React.useState<Point | null>(null);
  const [importMsg, setImportMsg] = React.useState('');
  const sgfInputRef = React.useRef<HTMLInputElement | null>(null);

  const rerender = () => setTick((t) => t + 1);

  const loadNext = (nextProfile: UserTrainingProfile, nextProblems: TsumegoProblem[] = problems, colId: string = collectionId) => {
    const next = selectNextProblem(nextProblems, nextProfile, { collectionId: colId }) ?? nextProblems[0];
    if (next) {
      setSession(new TsumegoSession(next));
      setHintPt(null);
      rerender();
    }
  };

  const handlePlay = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = (event.target as Element).closest?.('[data-x]') as HTMLElement | null;
    if (!target) return;
    const pt: Point = { x: Number(target.dataset.x), y: Number(target.dataset.y) };
    const res = session.playMove(pt);
    if (!res.accepted) {
      setImportMsg(res.reason || '非法落子');
      return;
    }
    setImportMsg('');
    setHintPt(null);
    if (res.outcome) {
      const updated = recordAttempt(profile, session.problem, res.outcome, session.getElapsedMs());
      setProfile(updated);
      saveProfile(updated);
    }
    rerender();
  };

  const handleImportPack = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseTsumegoSgfCollection(text, {
        idPrefix: `user-${Date.now().toString(36)}`,
        collectionId: 'user-imported',
        defaultRank: profile.currentRank,
      });
      if (parsed.length === 0) {
        setImportMsg('未在文件中识别到有效死活题');
        return;
      }
      const merged = [...problems, ...parsed];
      setProblems(merged);
      setCollectionId('user-imported');
      setImportMsg(`已导入 ${parsed.length} 道死活题（${file.name}）`);
      loadNext(profile, merged, 'user-imported');
    } catch (e) {
      setImportMsg(`导入失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const snap = session.getSnapshot();
  const status = session.getStatus();
  const statusColor = status === 'solved' ? THEME_TOKENS.accentBright : status === 'wrong' ? '#fca5a5' : 'inherit';

  const boardState: BoardViewState = {
    size: snap.size,
    board: snap.board,
    moveOrder: snap.moveOrder,
    lastMove: snap.lastMove,
    koPoint: snap.koPoint,
    nextPlayer: snap.nextPlayer,
    markers: hintPt ? [...snap.markers, { kind: 'TR', point: hintPt }] : snap.markers,
    candidates: [],
    candidatesToPlay: snap.nextPlayer,
    showMoveNumbers: 'all',
    lastN: 8,
    showCoords: true,
    perspective: 'black',
    interactive: status === 'playing',
    uid: 'gosoul-tsumego-board',
  };
  const boardSvg = renderBoardSvg(boardState).replace(/<rect class="gb-wood"[^>]*\/>/, '');

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
    h('input', {
      ref: sgfInputRef, type: 'file', accept: '.sgf,text/plain', style: { display: 'none' },
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0];
        if (f) void handleImportPack(f);
        e.target.value = '';
      },
    }),

    // 1. 自适应训练状态卡
    h('div', { style: glassCard },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 } },
        h('strong', { style: { fontSize: 15 } }, '死活题训练（MakaGO 自适应引擎）'),
        h('button', { type: 'button', style: { ...miniButton, minHeight: 34, fontSize: 12 }, onClick: () => sgfInputRef.current?.click() }, '导入 SGF 题集')),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginBottom: 8 } },
        h('div', { style: subCard },
          h('div', { style: { fontSize: 14, fontWeight: 700, color: THEME_TOKENS.accentBright } }, formatRank(profile.currentRank)),
          h('div', { style: { fontSize: 10, opacity: 0.72 } }, '当前推荐级别')),
        h('div', { style: subCard },
          h('div', { style: { fontSize: 14, fontWeight: 700, color: THEME_TOKENS.accentBright } }, `${profile.streak}`),
          h('div', { style: { fontSize: 10, opacity: 0.72 } }, `连胜（最高 ${profile.bestStreak}）`)),
        h('div', { style: subCard },
          h('div', { style: { fontSize: 14, fontWeight: 700 } }, `${profile.solved}/${profile.attempts}`),
          h('div', { style: { fontSize: 10, opacity: 0.72 } }, '已解 / 总作答')),
        h('div', { style: subCard },
          h('div', { style: { fontSize: 14, fontWeight: 700, color: '#fbbf24' } }, `${profile.dueReviewIds.length}`),
          h('div', { style: { fontSize: 10, opacity: 0.72 } }, '待复习错题'))),
      h('select', {
        value: collectionId,
        onChange: (e: { target: { value: string } }) => {
          const nextCol = e.target.value;
          setCollectionId(nextCol);
          loadNext(profile, problems, nextCol);
        },
        style: { width: '100%', minHeight: 38, borderRadius: 8, border: THEME_TOKENS.border, background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 10px', fontSize: 12 },
      },
      h('option', { value: 'all' }, `全部可用题库（当前已载入 ${problems.length} 题）`),
      ...BUILTIN_COLLECTIONS.filter((c) => c.sourceFormat !== 'makago-sgf').map((c) => h('option', { key: c.id, value: c.id }, `${c.name}`)),
      problems.some((p) => p.collectionId === 'user-imported') ? h('option', { value: 'user-imported' }, '用户导入 SGF 题集') : null)),

    importMsg ? h('div', { style: { padding: '7px 10px', borderRadius: 8, background: 'rgba(245,158,11,0.14)', border: '1px solid rgba(245,158,11,0.35)', fontSize: 12, color: '#fde68a' } }, importMsg) : null,

    // 2. 当前题目信息 + 棋盘
    h('div', { style: glassCard },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8, flexWrap: 'wrap' } },
        h('div', null,
          h('strong', { style: { fontSize: 14 } }, session.problem.title),
          h('div', { style: { fontSize: 11, opacity: 0.72 } }, `${session.problem.rankLabel} · ${session.problem.toPlay === 'B' ? '黑先' : '白先'}`)),
        h('span', { style: { fontSize: 12, fontWeight: 600, color: statusColor } },
          status === 'solved' ? '✓ 正解过关' : status === 'wrong' ? '✕ 错着（请重做）' : '请点击棋盘作答')),

      h('div', {
        className: 'gosoul-board',
        onClick: handlePlay,
        style: { width: '100%', maxWidth: 540, margin: '0 auto', aspectRatio: '1 / 1', background: '#d8b46a', borderRadius: 8, padding: 6, boxSizing: 'border-box' },
        dangerouslySetInnerHTML: { __html: boardSvg },
      }),

      h('div', { style: { marginTop: 8, fontSize: 12, color: statusColor, minHeight: 20 } }, session.getComment()),

      h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 } },
        h('button', { type: 'button', style: miniButton, onClick: () => { session.retry(); setHintPt(null); rerender(); } }, '重做本题'),
        h('button', {
          type: 'button', style: miniButton,
          onClick: () => {
            const pt = session.getHintPoint();
            if (pt) setHintPt(pt);
            else setImportMsg('当前节点暂无提示');
          },
        }, '提示一手'),
        h('button', { type: 'button', style: primaryButton, onClick: () => loadNext(profile) }, '下一题（自适应）'))));
}
