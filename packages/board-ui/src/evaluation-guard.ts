/**
 * 评估归属判定（纯函数，无框架依赖）。
 *
 * 解决的问题：用 `useEffect([currentId, analysisRevision])` 清空评估会带来三类错误——
 *  1) effect 在渲染之后才执行：新节点的第一帧会短暂画出旧节点的候选；
 *  2) 首次载入/重新 sync 时 effect 把刚写入的评估清掉（“复盘模式没有候选”）；
 *  3) 只按 nodeId 判断：载入另一盘棋后若节点 id 重复（如 n0/n1…），旧棋局的候选会套到新棋局上。
 *
 * 做法：评估和它的“身份”一起存；渲染时用当前身份派生要不要显示，不用 effect 清空。
 */
export type Revision = number | string | null | undefined;

export interface EvalIdentity {
  /** 棋局世代：每次整体替换棋局（loadSgf / 棋谱库打开 / 新建）自增；节点 id 只在同一世代内有意义 */
  gameEpoch: string | number;
  nodeId: string;
  /** 影响评估结果的设置版本（贴目 / 规则 / 分析参数） */
  analysisRevision: Revision;
}

export interface StoredEvaluation<E> { identity: EvalIdentity; evaluation: E }

export type EvalValidity = 'fresh' | 'stale-revision' | 'other-node' | 'other-game' | 'none';

const known = (r: Revision): r is number | string => r !== null && r !== undefined;

/** stored 相对 current 的版本关系；无法比较时返回 unknown */
function relation(stored: Revision, current: Revision): 'same' | 'older' | 'newer' | 'unknown' {
  if (!known(stored) || !known(current)) return 'unknown';
  if (stored === current) return 'same';
  if (typeof stored === 'number' && typeof current === 'number') return stored < current ? 'older' : 'newer';
  return 'older'; // 字符串版本无法排序：不相等就按过期处理（保守）
}

export function checkEvaluation<E>(stored: StoredEvaluation<E> | null | undefined, current: EvalIdentity): EvalValidity {
  if (!stored) return 'none';
  const a = stored.identity;
  if (a.gameEpoch !== current.gameEpoch) return 'other-game';
  if (a.nodeId !== current.nodeId) return 'other-node';
  return relation(a.analysisRevision, current.analysisRevision) === 'older' ? 'stale-revision' : 'fresh';
}

export interface PickedEvaluation<E> {
  validity: EvalValidity;
  /** 允许显示的评估：fresh 与 stale-revision（后者应灰显）；其它一律 null，绝不把旧候选画到新棋盘上 */
  evaluation: E | null;
  dim: boolean;
}

export function pickEvaluation<E>(stored: StoredEvaluation<E> | null | undefined, current: EvalIdentity): PickedEvaluation<E> {
  const validity = checkEvaluation(stored, current);
  const show = validity === 'fresh' || validity === 'stale-revision';
  return { validity, evaluation: show ? stored!.evaluation : null, dim: validity === 'stale-revision' };
}

/**
 * 迟到事件的准入：只接收“当前世代 + 当前节点 + 不比当前设置版本更旧”的评估。
 * 版本更新的评估（快照事件还没到）允许接收；之后快照到达即为 fresh。
 */
export function shouldAcceptEvaluation(incoming: EvalIdentity, current: EvalIdentity): boolean {
  if (incoming.gameEpoch !== current.gameEpoch || incoming.nodeId !== current.nodeId) return false;
  return relation(incoming.analysisRevision, current.analysisRevision) !== 'older';
}
