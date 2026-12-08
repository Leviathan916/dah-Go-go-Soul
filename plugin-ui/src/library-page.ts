import { THEME_TOKENS, glassCard, miniButton, primaryButton, subCard } from './ui-theme';

export interface LibraryEntryItem {
  id: string;
  name: string;
  source: string;
  createdAt: string;
  moveCount: number;
  mainlineCount?: number;
  black: string;
  white: string;
}

export interface LibraryPageProps {
  React: typeof import('react');
  h: typeof import('react').createElement;
  entries: LibraryEntryItem[];
  aliases: Record<string, string>;
  busyId: string;
  query: string;
  sourceFilter: 'all' | 'review' | 'study' | 'import';
  sortBy: 'recent' | 'moves';
  onQueryChange: (q: string) => void;
  onSourceFilterChange: (f: 'all' | 'review' | 'study' | 'import') => void;
  onSortByChange: (s: 'recent' | 'moves') => void;
  onRefresh: () => void;
  onImportClick: () => void;
  onImportUrl?: (url: string, customName?: string, importId?: string) => Promise<void>;
  onCancelImport?: (importId: string) => Promise<void>;
  onOpen: (id: string, name: string) => void;
  onRename: (id: string, nextName: string) => void;
  onDelete: (id: string, name: string) => void;
}

export function LibraryPage(props: LibraryPageProps) {
  const { React, h, entries, aliases, busyId, query, sourceFilter, sortBy } = props;
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [nameDraft, setNameDraft] = React.useState('');
  const [urlPanelOpen, setUrlPanelOpen] = React.useState(false);
  const [urlDraft, setUrlDraft] = React.useState('');
  const [urlNameDraft, setUrlNameDraft] = React.useState('');
  const [urlBusy, setUrlBusy] = React.useState(false);
  const [urlNotice, setUrlNotice] = React.useState('');
  const urlAttemptRef = React.useRef(0);
  const currentImportIdRef = React.useRef('');
  const q = query.trim().toLowerCase();

  const displayName = (item: LibraryEntryItem): string => (aliases[item.id] ?? item.name).trim() || item.name;

  const filtered = entries
    .filter((e) => sourceFilter === 'all' || e.source === sourceFilter)
    .filter((e) => {
      if (!q) return true;
      const dn = displayName(e).toLowerCase();
      return dn.includes(q) || e.name.toLowerCase().includes(q) || e.black.toLowerCase().includes(q) || e.white.toLowerCase().includes(q);
    })
    .slice()
    .sort((a, b) => (sortBy === 'moves' ? b.moveCount - a.moveCount : b.createdAt.localeCompare(a.createdAt)));

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
    h('div', { style: glassCard },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 } },
        h('strong', { style: { fontSize: 15 } }, `棋谱库（${filtered.length}/${entries.length}）`),
        h('div', { style: { display: 'flex', gap: 6 } },
          h('button', { type: 'button', style: { ...primaryButton, minHeight: 36, fontSize: 12 }, onClick: props.onImportClick }, '导入 SGF'),
          props.onImportUrl ? h('button', { type: 'button', style: { ...miniButton, minHeight: 36, fontSize: 12 }, onClick: () => setUrlPanelOpen((v) => !v) }, '链接导入') : null,
          h('button', { type: 'button', style: { ...miniButton, minHeight: 36, fontSize: 12 }, onClick: props.onRefresh }, '刷新'))),

      urlPanelOpen && props.onImportUrl
        ? h('div', { style: { ...subCard, marginBottom: 8, display: 'flex', flexDirection: 'column', gap: 6 } },
            h('div', { style: { fontSize: 12, fontWeight: 600 } }, '棋谱链接导入（OGS / 野狐 chessid 已接入；其他格式实验性）'),
            h('input', {
              value: urlDraft,
              placeholder: '粘贴野狐分享链接（如 https://h5.foxwq.com/yehunewshare/?chessid=...）',
              onChange: (e: { target: { value: string } }) => setUrlDraft(e.target.value),
              style: { minHeight: 36, borderRadius: 7, border: THEME_TOKENS.border, background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 9px', fontSize: 12 },
            }),
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
              h('input', {
                value: urlNameDraft,
                placeholder: '可选：自定义棋谱昵称',
                onChange: (e: { target: { value: string } }) => setUrlNameDraft(e.target.value),
                style: { flex: '1 1 140px', minHeight: 34, borderRadius: 7, border: THEME_TOKENS.border, background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 9px', fontSize: 12 },
              }),
              h('button', {
                type: 'button', disabled: urlBusy || !urlDraft.trim(),
                style: { ...primaryButton, minHeight: 34, fontSize: 12 },
                onClick: async () => {
                  const attempt = ++urlAttemptRef.current;
                  const importId = `kifu-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                  currentImportIdRef.current = importId;
                  setUrlNotice('');
                  setUrlBusy(true);
                  try {
                    await props.onImportUrl!(urlDraft.trim(), urlNameDraft.trim() || undefined, importId);
                    if (urlAttemptRef.current !== attempt) return;
                    setUrlDraft('');
                    setUrlNameDraft('');
                    setUrlPanelOpen(false);
                  } catch (e) {
                    if (urlAttemptRef.current === attempt) setUrlNotice(`导入失败：${e instanceof Error ? e.message : String(e)}`);
                  } finally {
                    if (urlAttemptRef.current === attempt) setUrlBusy(false);
                    currentImportIdRef.current = '';
                  }
                },
              }, urlBusy ? '拉取转换中（上限 5MB）…' : '转换并存入'),
              urlBusy
                ? h('button', {
                    type: 'button',
                    style: { ...miniButton, minHeight: 34, fontSize: 12 },
                    onClick: () => {
                      const importId = currentImportIdRef.current;
                      urlAttemptRef.current++;
                      setUrlBusy(false);
                      setUrlNotice('已请求取消；若宿主已完成入库，请刷新列表确认。');
                      if (importId && props.onCancelImport) void props.onCancelImport(importId).catch(() => {});
                    },
                  }, '取消')
                : null),
            urlNotice ? h('div', { style: { fontSize: 11, color: '#fde68a' } }, urlNotice) : null)
        : null,

      h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
        h('input', {
          value: query,
          placeholder: '搜索棋谱昵称或黑白棋手…',
          onChange: (e: { target: { value: string } }) => props.onQueryChange(e.target.value),
          style: { flex: '1 1 180px', minHeight: 38, borderRadius: 8, border: '1px solid rgba(148,163,184,0.28)', background: 'rgba(2,6,23,0.45)', color: 'inherit', padding: '0 10px', fontSize: 13 },
        }),
        h('select', {
          value: sourceFilter,
          onChange: (e: { target: { value: string } }) => props.onSourceFilterChange(e.target.value as LibraryPageProps['sourceFilter']),
          style: { minHeight: 38, borderRadius: 8, border: '1px solid rgba(148,163,184,0.28)', background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 8px', fontSize: 12 },
        },
        h('option', { value: 'all' }, '全部来源'),
        h('option', { value: 'review' }, '复盘'),
        h('option', { value: 'study' }, '打谱'),
        h('option', { value: 'import' }, '导入')),
        h('select', {
          value: sortBy,
          onChange: (e: { target: { value: string } }) => props.onSortByChange(e.target.value as LibraryPageProps['sortBy']),
          style: { minHeight: 38, borderRadius: 8, border: '1px solid rgba(148,163,184,0.28)', background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 8px', fontSize: 12 },
        },
        h('option', { value: 'recent' }, '按最近保存'),
        h('option', { value: 'moves' }, '按手数'))),

      filtered.length === 0
        ? h('div', { style: { ...subCard, marginTop: 10, fontSize: 13, opacity: 0.72, lineHeight: 1.5 } },
            entries.length === 0 ? '暂无保存的棋谱，请点击上方「导入 SGF」或在「复盘」页保存一局。' : '没有符合当前筛选条件的棋谱。')
        : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 } },
            ...filtered.map((item) => {
              const title = displayName(item);
              const isEditing = editingId === item.id;
              return h('div', {
                key: item.id,
                style: { ...subCard, display: 'flex', flexDirection: 'column', gap: 8 },
              },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                h('div', { style: { flex: 1, minWidth: 0 } },
                  h('div', { style: { fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, title),
                  h('div', { style: { fontSize: 11, opacity: 0.68, marginTop: 2 } },
                    `${item.source === 'study' ? '打谱' : item.source === 'import' ? '导入' : '复盘'} · ${item.moveCount} 手${typeof item.mainlineCount === 'number' ? `（主线 ${item.mainlineCount}）` : ''} · ${item.createdAt.slice(0, 10)}`)),
                h('button', {
                  type: 'button', disabled: busyId === item.id,
                  style: { ...primaryButton, minHeight: 34, padding: '0 10px', fontSize: 12 },
                  onClick: () => props.onOpen(item.id, title),
                }, busyId === item.id ? '载入中…' : '打开'),
                h('button', {
                  type: 'button', disabled: busyId === item.id,
                  style: { ...miniButton, minHeight: 34, padding: '0 9px', fontSize: 12 },
                  onClick: () => { setEditingId(isEditing ? null : item.id); setNameDraft(title); },
                }, '改名'),
                h('button', {
                  type: 'button', disabled: busyId === item.id,
                  style: { ...miniButton, minHeight: 34, padding: '0 9px', fontSize: 12, color: '#fca5a5' },
                  onClick: () => props.onDelete(item.id, title),
                }, '删除')),
              isEditing
                ? h('div', { style: { display: 'flex', gap: 6, alignItems: 'center' } },
                    h('input', {
                      value: nameDraft,
                      placeholder: '输入自定义棋谱昵称…',
                      onChange: (e: { target: { value: string } }) => setNameDraft(e.target.value),
                      style: { flex: 1, minHeight: 34, borderRadius: 7, border: `1px solid ${THEME_TOKENS.accent}`, background: 'rgba(2,6,23,0.55)', color: 'inherit', padding: '0 8px', fontSize: 12 },
                    }),
                    h('button', {
                      type: 'button',
                      style: { ...primaryButton, minHeight: 34, padding: '0 10px', fontSize: 12 },
                      onClick: () => {
                        const clean = nameDraft.trim();
                        if (clean) props.onRename(item.id, clean);
                        setEditingId(null);
                      },
                    }, '确定'),
                    h('button', {
                      type: 'button',
                      style: { ...miniButton, minHeight: 34, padding: '0 9px', fontSize: 12 },
                      onClick: () => setEditingId(null),
                    }, '取消'))
                : null);
            }))));
}
