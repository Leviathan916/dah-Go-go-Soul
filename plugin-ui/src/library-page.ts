import { glassCard, miniButton, primaryButton, subCard } from './ui-theme';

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
  h: typeof import('react').createElement;
  entries: LibraryEntryItem[];
  busyId: string;
  query: string;
  sourceFilter: 'all' | 'review' | 'study' | 'import';
  sortBy: 'recent' | 'moves';
  onQueryChange: (q: string) => void;
  onSourceFilterChange: (f: 'all' | 'review' | 'study' | 'import') => void;
  onSortByChange: (s: 'recent' | 'moves') => void;
  onRefresh: () => void;
  onImportClick: () => void;
  onOpen: (id: string, name: string) => void;
  onDelete: (id: string, name: string) => void;
}

export function LibraryPage(props: LibraryPageProps) {
  const { h, entries, busyId, query, sourceFilter, sortBy } = props;
  const q = query.trim().toLowerCase();

  const filtered = entries
    .filter((e) => sourceFilter === 'all' || e.source === sourceFilter)
    .filter((e) => !q || e.name.toLowerCase().includes(q) || e.black.toLowerCase().includes(q) || e.white.toLowerCase().includes(q))
    .slice()
    .sort((a, b) => (sortBy === 'moves' ? b.moveCount - a.moveCount : b.createdAt.localeCompare(a.createdAt)));

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
    h('div', { style: glassCard },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 } },
        h('strong', { style: { fontSize: 15 } }, `棋谱库（${filtered.length}/${entries.length}）`),
        h('div', { style: { display: 'flex', gap: 6 } },
          h('button', { type: 'button', style: { ...miniButton, minHeight: 36, fontSize: 12 }, onClick: props.onImportClick }, '导入 SGF'),
          h('button', { type: 'button', style: { ...miniButton, minHeight: 36, fontSize: 12 }, onClick: props.onRefresh }, '刷新'))),

      h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
        h('input', {
          value: query,
          placeholder: '搜索棋谱名或黑白棋手…',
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
            entries.length === 0 ? '暂无保存的棋谱，请先在「复盘」工作台保存一局或点击上方「导入 SGF」。' : '没有符合当前筛选条件的棋谱。')
        : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 } },
            ...filtered.map((item) => h('div', {
              key: item.id,
              style: { ...subCard, display: 'flex', alignItems: 'center', gap: 10 },
            },
            h('div', { style: { flex: 1, minWidth: 0 } },
              h('div', { style: { fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, item.name),
              h('div', { style: { fontSize: 11, opacity: 0.68, marginTop: 2 } },
                `${item.source === 'study' ? '打谱' : item.source === 'import' ? '导入' : '复盘'} · ${item.moveCount} 手${typeof item.mainlineCount === 'number' ? `（主线 ${item.mainlineCount}）` : ''} · ${item.createdAt.slice(0, 10)}`)),
            h('button', {
              type: 'button', disabled: busyId === item.id,
              style: { ...primaryButton, minHeight: 36, fontSize: 12 },
              onClick: () => props.onOpen(item.id, item.name),
            }, busyId === item.id ? '载入中…' : '打开'),
            h('button', {
              type: 'button', disabled: busyId === item.id,
              style: { ...miniButton, minHeight: 36, fontSize: 12, color: '#fca5a5' },
              onClick: () => props.onDelete(item.id, item.name),
            }, '删除'))))));
}
