import { renderBoardSvg, type BoardViewState } from '@gosoul/board-ui';
import type { Point } from '@gosoul/core';
import {
  BUILTIN_COLLECTIONS,
  TsumegoSession,
  createInitialTrainingProfile,
  formatRank,
  loadBuiltinTsumegoProblems,
  parseMakaGoManifest,
  parseTsumegoSgfCollection,
  recordAttempt,
  selectNextProblem,
  type TsumegoCollectionMeta,
  type TsumegoProblem,
  type UserTrainingProfile,
} from '@gosoul/tsumego';
import { THEME_TOKENS, glassCard, miniButton, primaryButton, subCard } from './ui-theme';

export interface InstalledTsumegoPackView {
  id: string;
  version: string;
  problemCount: number;
  rankRange: [string, string];
  format: string;
  installedAt: string;
}

export interface TsumegoPageProps {
  React: typeof import('react');
  h: typeof import('react').createElement;
  callRpc?: <T>(type: string, payload?: unknown) => Promise<T>;
}

const PROFILE_KEY = 'gosoul.tsumegoProfile';
const IMPORTED_PACKS_KEY = 'gosoul.tsumegoImportedPacks';
const MANIFEST_KEY = 'gosoul.tsumegoManifest';

interface StoredPack {
  id: string;
  name: string;
  collectionId: string;
  sgfText: string;
  count: number;
  importedAt: string;
}

interface StoredManifest {
  baseUrl: string;
  collections: TsumegoCollectionMeta[];
}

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

function loadStoredPacks(): StoredPack[] {
  try {
    const raw = localStorage.getItem(IMPORTED_PACKS_KEY);
    if (raw) return JSON.parse(raw) as StoredPack[];
  } catch { /* 忽略 */ }
  return [];
}

function saveStoredPacks(packs: StoredPack[]): boolean {
  try { localStorage.setItem(IMPORTED_PACKS_KEY, JSON.stringify(packs)); return true; }
  catch { return false; }
}

function loadStoredManifest(): StoredManifest | null {
  try {
    const raw = localStorage.getItem(MANIFEST_KEY);
    if (raw) return JSON.parse(raw) as StoredManifest;
  } catch { /* 忽略 */ }
  return null;
}

function saveStoredManifest(m: StoredManifest | null): void {
  try {
    if (m) localStorage.setItem(MANIFEST_KEY, JSON.stringify(m));
    else localStorage.removeItem(MANIFEST_KEY);
  } catch { /* 忽略 */ }
}

function buildAllProblems(packs: StoredPack[]): TsumegoProblem[] {
  const base = loadBuiltinTsumegoProblems();
  for (const pk of packs) {
    try {
      const parsed = parseTsumegoSgfCollection(pk.sgfText, {
        idPrefix: pk.id,
        collectionId: pk.collectionId,
      });
      base.push(...parsed);
    } catch { /* 忽略损坏缓存 */ }
  }
  return base;
}

export function TsumegoPage(props: TsumegoPageProps) {
  const { React, h, callRpc } = props;
  const [storedPacks, setStoredPacks] = React.useState<StoredPack[]>(loadStoredPacks);
  const [problems, setProblems] = React.useState<TsumegoProblem[]>(() => buildAllProblems(loadStoredPacks()));
  const [manifestState, setManifestState] = React.useState<StoredManifest | null>(loadStoredManifest);
  const [importTab, setImportTab] = React.useState<'none' | 'sgf' | 'manifest' | 'release'>('none');
  const [manifestUrlDraft, setManifestUrlDraft] = React.useState('');
  const [releaseManifestDraft, setReleaseManifestDraft] = React.useState('');
  const [installedPacks, setInstalledPacks] = React.useState<InstalledTsumegoPackView[]>([]);
  const [installBusy, setInstallBusy] = React.useState(false);
  const [loadingShardId, setLoadingShardId] = React.useState('');
  const [pendingLocalColId, setPendingLocalColId] = React.useState<string>('user-imported');

  const [collectionId, setCollectionId] = React.useState<string>('all');
  const [profile, setProfile] = React.useState<UserTrainingProfile>(loadProfile);
  const [session, setSession] = React.useState<TsumegoSession>(() => {
    const initProblems = buildAllProblems(loadStoredPacks());
    const initProfile = loadProfile();
    const first = selectNextProblem(initProblems, initProfile) ?? initProblems[0]!;
    return new TsumegoSession(first);
  });
  const [, setTick] = React.useState(0);
  const [hintPt, setHintPt] = React.useState<Point | null>(null);
  const [importMsg, setImportMsg] = React.useState('');
  const sgfInputRef = React.useRef<HTMLInputElement | null>(null);
  const manifestInputRef = React.useRef<HTMLInputElement | null>(null);

  const rerender = () => setTick((t) => t + 1);

  const refreshInstalledPacks = React.useCallback(async () => {
    if (!callRpc) return;
    try {
      const res = await callRpc<{ packs: InstalledTsumegoPackView[] }>('tsumegoPackList');
      if (Array.isArray(res?.packs)) setInstalledPacks(res.packs);
    } catch { /* 忽略宿主未启用情况 */ }
  }, [callRpc]);

  React.useEffect(() => {
    void refreshInstalledPacks();
  }, [refreshInstalledPacks]);

  const loadNext = (nextProfile: UserTrainingProfile, nextProblems: TsumegoProblem[] = problems, colId: string = collectionId) => {
    const next = selectNextProblem(nextProblems, nextProfile, { collectionId: colId }) ?? nextProblems[0];
    if (next) {
      setSession(new TsumegoSession(next));
      setHintPt(null);
      rerender();
    }
  };

  const persistAndLoadSgf = (name: string, sgfText: string, targetCollectionId: string) => {
    const packId = `pk-${Date.now().toString(36)}`;
    const parsed = parseTsumegoSgfCollection(sgfText, {
      idPrefix: packId,
      collectionId: targetCollectionId,
      defaultRank: profile.currentRank,
    });
    if (parsed.length === 0) {
      setImportMsg('未在文件中识别到有效死活题');
      return;
    }
    const nextPack: StoredPack = {
      id: packId,
      name,
      collectionId: targetCollectionId,
      sgfText,
      count: parsed.length,
      importedAt: new Date().toISOString(),
    };
    const nextPacks = [...storedPacks.filter((p) => p.collectionId !== targetCollectionId || targetCollectionId === 'user-imported'), nextPack];
    setStoredPacks(nextPacks);
    const persisted = saveStoredPacks(nextPacks);
    const merged = buildAllProblems(nextPacks);
    setProblems(merged);
    setCollectionId(targetCollectionId);
    setImportMsg(persisted
      ? `已载入并持久化 ${parsed.length} 道死活题（${name}）`
      : `已载入 ${parsed.length} 道死活题（本地存储空间不足，刷新后会丢失）`);
    loadNext(profile, merged, targetCollectionId);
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

  const handleImportPack = async (file: File, targetColId = 'user-imported') => {
    try {
      const text = await file.text();
      persistAndLoadSgf(file.name, text, targetColId);
    } catch (e) {
      setImportMsg(`导入失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleLoadManifestText = (jsonText: string, baseUrl: string) => {
    try {
      const cols = parseMakaGoManifest(jsonText);
      const next: StoredManifest = { baseUrl, collections: cols };
      setManifestState(next);
      saveStoredManifest(next);
      setImportMsg(`已载入 MakaGO 题集索引（共 ${cols.length} 个题集）`);
    } catch (e) {
      setImportMsg(`索引解析失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleFetchManifestUrl = async () => {
    const url = manifestUrlDraft.trim();
    if (!url) return;
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      const base = url.replace(/[^/]*$/, '');
      handleLoadManifestText(text, base);
    } catch (e) {
      setImportMsg(`拉取 collections.json 失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleLoadShard = async (col: TsumegoCollectionMeta) => {
    if (manifestState?.baseUrl && col.shardPath) {
      setLoadingShardId(col.id);
      try {
        const shardUrl = new URL(col.shardPath, manifestState.baseUrl).toString();
        const resp = await fetch(shardUrl);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const sgfText = await resp.text();
        persistAndLoadSgf(col.name, sgfText, col.id);
      } catch (e) {
        setImportMsg(`分片加载失败：${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setLoadingShardId('');
      }
      return;
    }
    setPendingLocalColId(col.id);
    sgfInputRef.current?.click();
  };

  const handleReleaseInstall = async () => {
    if (!callRpc) {
      setImportMsg('当前未连接宿主 RPC，无法调用题库安装器');
      return;
    }
    const raw = releaseManifestDraft.trim();
    if (!raw) {
      setImportMsg('请先粘贴 TsumegoPackManifest JSON 清单');
      return;
    }
    setInstallBusy(true);
    try {
      const res = await callRpc<{ instance: InstalledTsumegoPackView; reused: boolean }>('tsumegoPackInstall', {
        manifestJson: raw,
        allowUnverified: false,
      });
      setImportMsg(`题库 ${res.instance.id}（${res.instance.problemCount} 题）${res.reused ? '已复用本地缓存' : '下载校验并安装完成'}`);
      await refreshInstalledPacks();
    } catch (e) {
      setImportMsg(`下载安装失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setInstallBusy(false);
    }
  };

  const handleLoadInstalledPack = async (packId: string) => {
    if (!callRpc) return;
    setLoadingShardId(packId);
    try {
      const res = await callRpc<{ id: string; name: string; sgfText: string }>('tsumegoPackLoad', { id: packId });
      persistAndLoadSgf(res.name || res.id, res.sgfText, `installed-${res.id}`);
    } catch (e) {
      setImportMsg(`载入已安装题库失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLoadingShardId('');
    }
  };

  const clearImported = () => {
    setStoredPacks([]);
    saveStoredPacks([]);
    const base = buildAllProblems([]);
    setProblems(base);
    setCollectionId('all');
    setImportMsg('已清空本地导入题集，保留内置示例题。');
    loadNext(profile, base, 'all');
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

  const importedCollections = Array.from(new Map(storedPacks.map((p) => [p.collectionId, p.name])).entries());

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
    h('input', {
      ref: sgfInputRef, type: 'file', accept: '.sgf,text/plain', style: { display: 'none' },
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0];
        if (f) void handleImportPack(f, pendingLocalColId);
        setPendingLocalColId('user-imported');
        e.target.value = '';
      },
    }),
    h('input', {
      ref: manifestInputRef, type: 'file', accept: '.json,application/json', style: { display: 'none' },
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0];
        if (f) void f.text().then((t) => handleLoadManifestText(t, ''));
        e.target.value = '';
      },
    }),

    // 1. 自适应训练状态卡 + 三合一导入/下载面板
    h('div', { style: glassCard },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 8 } },
        h('strong', { style: { fontSize: 15 } }, '死活题训练（MakaGO 自适应引擎）'),
        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
          h('button', {
            type: 'button',
            style: importTab === 'sgf' ? primaryButton : { ...miniButton, minHeight: 34, fontSize: 12 },
            onClick: () => { setPendingLocalColId('user-imported'); sgfInputRef.current?.click(); },
          }, '本地 SGF'),
          h('button', {
            type: 'button',
            style: importTab === 'manifest' ? primaryButton : { ...miniButton, minHeight: 34, fontSize: 12 },
            onClick: () => setImportTab((t) => (t === 'manifest' ? 'none' : 'manifest')),
          }, 'collections.json'),
          h('button', {
            type: 'button',
            style: importTab === 'release' ? primaryButton : { ...miniButton, minHeight: 34, fontSize: 12 },
            onClick: () => setImportTab((t) => (t === 'release' ? 'none' : 'release')),
          }, 'Release 下载'),
          storedPacks.length > 0
            ? h('button', { type: 'button', style: { ...miniButton, minHeight: 34, fontSize: 12, color: '#fca5a5' }, onClick: clearImported }, '清空导入')
            : null)),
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
      h('option', { value: 'all' }, `全部可用题库（当前已载入 ${problems.length} 题；含 10 道基础吃子/手筋示例）`),
      ...BUILTIN_COLLECTIONS.filter((c) => c.sourceFormat !== 'makago-sgf').map((c) => h('option', { key: c.id, value: c.id }, `${c.name}`)),
      ...importedCollections.map(([id, name]) => h('option', { key: id, value: id }, `已载入：${name}`))),

      // collections.json 分片面板
      importTab === 'manifest'
        ? h('div', { style: { ...subCard, marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 } },
            h('div', { style: { fontSize: 12, fontWeight: 600 } }, 'MakaGO 2.6 万题分片索引（collections.json）'),
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
              h('input', {
                value: manifestUrlDraft,
                placeholder: '粘贴 collections.json 地址（或选本地文件）…',
                onChange: (e: React.ChangeEvent<HTMLInputElement>) => setManifestUrlDraft(e.target.value),
                style: { flex: '1 1 180px', minHeight: 34, borderRadius: 7, border: THEME_TOKENS.border, background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 8px', fontSize: 12 },
              }),
              h('button', { type: 'button', style: { ...primaryButton, minHeight: 34, fontSize: 12 }, onClick: () => void handleFetchManifestUrl() }, '拉取索引'),
              h('button', { type: 'button', style: { ...miniButton, minHeight: 34, fontSize: 12 }, onClick: () => manifestInputRef.current?.click() }, '本地 JSON')),
            manifestState
              ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflowY: 'auto' } },
                  ...manifestState.collections.map((c) => h('div', {
                    key: c.id,
                    style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '5px 8px', borderRadius: 6, background: 'rgba(2,6,23,0.45)', fontSize: 11 },
                  },
                  h('div', null,
                    h('div', { style: { fontWeight: 600 } }, c.name),
                    h('div', { style: { opacity: 0.7 } }, `${formatRank(c.rankRange[0])}–${formatRank(c.rankRange[1])} · ${c.totalCount} 题`)),
                  h('button', {
                    type: 'button', disabled: loadingShardId === c.id,
                    style: { ...miniButton, minHeight: 30, fontSize: 11 },
                    onClick: () => void handleLoadShard(c),
                  }, loadingShardId === c.id ? '加载中…' : (manifestState.baseUrl && c.shardPath ? '下载分片' : '选 SGF 载入')))))
              : h('div', { style: { fontSize: 11, opacity: 0.7 } }, '载入 collections.json 后可按题集与级别按需加载 MakaGO 分片。'))
        : null,

      // 从 Release / 镜像一键下载（接 installTsumegoPack）
      importTab === 'release'
        ? h('div', { style: { ...subCard, marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 } },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
              h('span', { style: { fontSize: 12, fontWeight: 600 } }, '从 Release / 镜像一键下载题库包（SHA-256 校验）'),
              h('button', { type: 'button', style: { ...miniButton, minHeight: 28, fontSize: 11 }, onClick: () => void refreshInstalledPacks() }, '刷新已安装')),
            h('textarea', {
              value: releaseManifestDraft,
              rows: 4,
              placeholder: '粘贴 TsumegoPackManifest JSON（含 kind:"tsumego-pack", url, sha256, size, problemCount）…',
              onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setReleaseManifestDraft(e.target.value),
              style: { width: '100%', boxSizing: 'border-box', borderRadius: 7, border: THEME_TOKENS.border, background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: 8, fontSize: 11, fontFamily: 'monospace' },
            }),
            h('button', {
              type: 'button', disabled: installBusy,
              style: { ...primaryButton, minHeight: 36, fontSize: 12 },
              onClick: () => void handleReleaseInstall(),
            }, installBusy ? '下载校验安装中…' : '一键下载并安装题库包'),
            installedPacks.length > 0
              ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 } },
                  h('div', { style: { fontSize: 11, opacity: 0.78 } }, `已安装离线题库（${installedPacks.length}）`),
                  ...installedPacks.map((pk) => h('div', {
                    key: pk.id,
                    style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: 6, background: 'rgba(2,6,23,0.45)', fontSize: 11 },
                  },
                  h('div', null,
                    h('div', { style: { fontWeight: 600 } }, `${pk.id} · v${pk.version}`),
                    h('div', { style: { opacity: 0.7 } }, `${pk.rankRange?.[0] ?? '30k'}–${pk.rankRange?.[1] ?? '9d'} · ${pk.problemCount} 题`)),
                  h('button', {
                    type: 'button', disabled: loadingShardId === pk.id,
                    style: { ...primaryButton, minHeight: 30, padding: '0 10px', fontSize: 11 },
                    onClick: () => void handleLoadInstalledPack(pk.id),
                  }, loadingShardId === pk.id ? '载入中…' : '载入做题'))))
              : h('div', { style: { fontSize: 11, opacity: 0.65 } }, '暂无通过 Release 安装器下载的离线题库。'))
        : null),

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
