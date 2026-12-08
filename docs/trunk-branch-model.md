# ADR：主干 / 分支模型与误触分支回收

- 状态：提议（Proposed）
- 日期：2026-12-08
- 关联：`docs/handoff-claude-library.md`、`reports/open-chain-audit.md`
- 目标：把“棋谱文档”“主线”“当前研究路线”分开，并处理打谱/复盘时误触产生分支的情况。

---

## 1. 结论

1. **不拆成两份 SGF**。整棵 SGF 树仍是唯一文档。
2. “主干 / 分支”是同一棵树上的两个投影：
   - `Trunk`：显式主线，根到某个终点；
   - `Route`：当前正在看的路线，可以偏离主线。
3. 打谱模式默认**不创建分支**；需要研究时显式进入研究模式。
4. 万一手滑创建了分支，该分支先标记为 **provisional（临时）**；当用户沿分支退回主干时，提示：
   - 取消这个分支；
   - 保留为研究分支；
   - 继续待在此分支。
5. 只有 `provisional` 且由本次用户操作创建的分支才会触发提示。载入的旧分支、AI 分支、已保存分支不提示删除。

---

## 2. 数据模型

```ts
interface GameDocument {
  root: TreeNode;
  /** 主线：根到终点，存 move 序列而不是 node id */
  trunkPath: RouteStep[];
  /** 分支元数据，key 为锚点 + 分支首手 */
  branches: Record<string, BranchMeta>;
  version: number;
}

interface RouteStep {
  color: 'B' | 'W';
  point: { x: number; y: number } | null; // null = pass
  /** 同层同着法消歧用 */
  ordinal: number;
}

interface Route {
  path: RouteStep[];
  currentNodeId: string;
  label?: string;
}

type BranchStatus =
  | 'provisional' // 刚创建，尚未确认
  | 'kept'        // 用户明确保留
  | 'promoted'    // 已转为主线
  | 'imported';   // 从 SGF / 库载入

interface BranchMeta {
  id: string;
  anchorMoveNumber: number;
  firstMove: RouteStep;
  status: BranchStatus;
  createdBy: 'tap' | 'research' | 'ai' | 'import';
  createdAt: number;
  /** 本次会话创建；用于判断是否提示 */
  sessionId: string;
  /** 是否有库条目/导出引用；有则禁止静默删除 */
  referenced: boolean;
  /** 用户已经选择“继续查看/稍后处理”，避免反复弹 */
  dismissed?: boolean;
}
```

### 为什么不用 node id

SGF 导出/重解析后 node id 会漂移（已经踩过 `n130` 不存在的坑）。持久化只存：

- 颜色
- 坐标（pass 用 null）
- 同层序号 `ordinal`

载入时沿树逐层匹配。

---

## 3. 分支生命周期

```text
用户落子（非主线）
        │
        ▼
   provisional
   ├─ 用户退回主干 ──► 提示
   │     ├─ 取消 ──► 删除分支子树 ──► 回主干
   │     ├─ 保留 ──► kept ──► 回主干，分支留下
   │     └─ 继续 ──► 留在 provisional
   ├─ 用户显式“保留分支” ──► kept
   ├─ 用户“转为主线” ──► promoted
   └─ 崩溃/重启 ──► 读 autosave，标 provisional，下次进入提示
```

### 3.1 触发提示的精确条件

同时满足才提示：

1. 分支 `status === 'provisional'`；
2. `createdBy === 'tap'`（用户误触/普通落子），不是 AI 自动分支或导入分支；
3. `sessionId` 等于当前会话；
4. 游标从该分支回到 `Trunk` 上的节点（或用户点“回到主线”）；
5. 分支没有被保存/导出/转为主线（`referenced === false`）；
6. 用户没有对这条分支选过“稍后处理”（`dismissed !== true`）。

### 3.2 不提示的情况

- 分支是载入的旧分支；
- 分支已经是 `kept/promoted/imported`；
- 当前只是沿分支内部前后走，没有回到主干；
- 用户在研究模式里显式“保留”；
- 分支已被库条目/导出引用；
- 同一分支本次已经提示过，用户选了“继续”。

---

## 4. 交互设计

### 4.1 提示形态

优先用**非阻塞的底部提示条**，不要用全屏 modal：

```text
刚才第 12 手（黑 R14）形成了一个临时分支（3 手）
[取消分支并回主线]  [保留为研究分支]  [继续查看]
```

- “取消分支并回主线”：删掉临时分支，回主干；
- “保留为研究分支”：分支变 `kept`，回主干；
- “继续查看”：留在分支，标 `dismissed`，本次不再弹。

默认焦点放在“取消分支并回主线”（误触概率更高），但删除动作需要一次确认：

```text
确定删除这个临时分支？该分支尚未保存。
[删除] [返回]
```

### 4.2 视觉标记

- 临时分支：手数条锚点显示空心圆点；
- 保留分支：实心圆点；
- 主线：金色/主题色；
- 当前路线偏离主线：手数条用“研究中”色，并在顶部显示：

```text
研究中 · 第 12 手之后 · 分支 A
[回到主线]
```

### 4.3 打谱模式防误触

打谱模式（kifu）默认：

- 棋盘点击**只做导航，不落子**；
- 想研究某手，必须点“在此研究”或切到研究模式；
- 这样误触不会直接写树。

如果产品仍允许打谱落子，则所有落子都先进入 `provisional`，并在退回主干时提示。

---

## 5. 与保存/打开链路的关系

- `librarySave` 默认保存**整棵树 + trunkPath + 当前 routePath**；
- 临时分支（`provisional`）默认**不写入正式库**，除非用户选“保留”；
- 自动保存槽写入 `_autosave/last-replaced.sgf` 时保留 `provisional` 标记，崩溃后可恢复并提示；
- `libraryOpen` 返回 `{ documentEpoch, trunkPath, routePath, branchMeta }`，客户端只消费，不重算；
- 分支结构变化（创建/删除/保留/转主线）→ `docEpoch++`；
- 仅切换路线 → `rev++`，不重传整棵树。

---

## 6. 边缘情况

| 情况 | 处理 |
| --- | --- |
| 连续误触多手 | 仍算一个 provisional 分支，提示里显示总手数 |
| 分支上又开分支 | 只对外层 provisional 分支提示；内部子分支随父分支一起处理 |
| 用户先保留后想删 | 从分支抽屉显式删除，需确认 |
| 分支已转主线 | 永不提示删除；只能通过“撤销转主线”恢复 |
| 分支被库条目引用 | 禁止静默删除；提示“该分支已被棋谱库引用” |
| App 崩溃 | autosave 恢复，provisional 标记保留，下次回主干提示 |
| 同层同着法 | 用 `ordinal` 消歧，不能只靠 move 序列 |
| 空节点/摆子 | 路线匹配跳过非着法节点，但保留节点位置 |
| 分支很长 | 提示不显示全部手数，只显示长度；详情进分支抽屉 |

---

## 7. 测试清单

1. 打谱模式点棋盘：不创建分支（或只创建 provisional，不落正式树）。
2. 研究模式落子 → 退回主干：弹提示。
3. 选“取消”：分支子树删除，`docEpoch++`，棋盘回主干。
4. 选“保留”：分支 `kept`，回主干，分支抽屉可见。
5. 选“继续”：不弹，留在分支，`dismissed=true`。
6. 载入旧分支 → 退回主干：不弹。
7. 分支被库引用 → 删除入口禁用/提示。
8. 分支转主线 → 不弹，trunkPath 更新，分析缓存不失效。
9. 崩溃恢复：autosave 中 provisional 分支存在，重启后提示。
10. 连续打开 A/B + 分支提示不串台（依赖 stamp/docEpoch）。

---

## 8. 分期落地

### 第一阶段（最小）

- `Trunk/Route` 类型与只读分支抽屉
- 打谱模式防误触
- provisional 标记 + 回主干提示
- “取消 / 保留 / 继续”三个动作

### 第二阶段

- 转为主线（重排 children）
- 分支重命名/删除
- Route 持久化到棋谱库

### 第三阶段

- doc/cursor/eval 三路快照
- 分支索引与移动端按需加载
- AI PV 预览层与“固化分支”

---

## 9. 一句话

**误触不是靠“记住手滑”解决，而是靠“临时分支 + 回主干提示 + 打谱防误触”三层兜底。**
