import type { GameSnapshot, LineEntry, Move, TreeNodeView } from '@gosoul/core';

export interface BranchSummary {
  anchorId: string;
  anchorMoveNumber: number;
  nodeId: string;
  move: Move | null;
  moveNumber: number;
  length: number;
  name?: string;
}

/** SGF 的第一子节点链就是当前主干。 */
export function trunkNodes(snapshot: Pick<GameSnapshot, 'tree'>): TreeNodeView[] {
  const out: TreeNodeView[] = [];
  let node: TreeNodeView | undefined = snapshot.tree;
  while (node) {
    out.push(node);
    node = node.children[0];
  }
  return out;
}

export function trunkNodeIds(snapshot: Pick<GameSnapshot, 'tree'>): Set<string> {
  return new Set(trunkNodes(snapshot).map((n) => n.id));
}

export function isOnTrunk(snapshot: Pick<GameSnapshot, 'tree' | 'path'>, nodeId = snapshot.path[snapshot.path.length - 1]): boolean {
  return trunkNodeIds(snapshot).has(nodeId ?? '');
}

/** 当前节点退回最近的主干节点；已经在主干则返回当前节点。 */
export function nearestTrunkNode(snapshot: Pick<GameSnapshot, 'tree' | 'path'>, nodeId = snapshot.path[snapshot.path.length - 1]): string | undefined {
  const trunk = trunkNodeIds(snapshot);
  for (let i = snapshot.path.length - 1; i >= 0; i--) {
    const id = snapshot.path[i]!;
    if (trunk.has(id)) return id;
  }
  return nodeId ? snapshot.path[0] : undefined;
}

function branchLength(node: TreeNodeView): number {
  let length = 1;
  let cur = node.children[0];
  while (cur) { length++; cur = cur.children[0]; }
  return length;
}

/** 主干上每个锚点的非第一子分支摘要。 */
export function listBranches(snapshot: Pick<GameSnapshot, 'tree'>): BranchSummary[] {
  const out: BranchSummary[] = [];
  for (const anchor of trunkNodes(snapshot)) {
    for (const child of anchor.children.slice(1)) {
      out.push({
        anchorId: anchor.id,
        anchorMoveNumber: anchor.moveNumber,
        nodeId: child.id,
        move: child.move,
        moveNumber: child.moveNumber,
        length: branchLength(child),
        ...(child.name ? { name: child.name } : {}),
      });
    }
  }
  return out;
}

/** 当前主线手数（不含根）。 */
export function trunkMoveCount(snapshot: Pick<GameSnapshot, 'tree'>): number {
  return Math.max(0, trunkNodes(snapshot).length - 1);
}

/** 当前路径是否偏离主干。 */
export function isBranchRoute(snapshot: Pick<GameSnapshot, 'tree' | 'path'>, nodeId?: string): boolean {
  return !isOnTrunk(snapshot, nodeId);
}

/** 给 UI 用的当前路线手数。 */
export function routeMoveCount(snapshot: Pick<GameSnapshot, 'path'>): number {
  return Math.max(0, snapshot.path.length - 1);
}

export type { LineEntry };
