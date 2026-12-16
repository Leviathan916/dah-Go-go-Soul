# 复盘交互 UI 交接（Claude 接手）

- 日期：2026-12-08
- 决定：复盘功能的交互 UI 整体交给 Claude，目标交互参考 **涨棋网**。
- 本文只记录现状、边界与接口；**不代表当前实现已经达到涨棋网体验**。

## 1. 当前代码位置

| 文件 | 作用 | 归属 |
| --- | --- | --- |
| `plugin-ui/src/client.ts` | 侧栏「棋魂」入口、主面板、棋盘/导航、设置、分析卡、复盘占位交互 | 可整体替换/重构 |
| `packages/board-ui/src/*` | 棋盘渲染、候选、PV、模式、设置纯逻辑、布局/返回栈 | 尽量复用 |
| `packages/board-ui/src/move-quality.ts` | 俗手/疑问手/恶手分类（纯函数） | 可复用 |
| `packages/board-ui/src/heat.ts` | 一选/二选/三选颜色（`RANK_COLORS`） | 可复用 |
| `plugin-ui/src/client.ts` 的 `Workbench` | 最小工作台 | Claude 可替换 |

构建：`npm run build:ui`（产物 `plugin-ui/client.js`）；`npm run build:bundles` 同时构建宿主。
改完必须重启 App/DSH（客户端 bundle 是页面加载时快照）。

## 2. 入口与关闭

- 入口：`sidebar.panellist`，`id: 'gosoul'`，`order: 29`，`label: () => '棋魂'`，icon + 文字。
- 面板：`main` key `gosoul`。
- 关闭：`ctx.layout.selectPanel(null)`；侧栏「对话」也可。
- 不要替换 `sidebar` 本体，也不要把工作台塞进侧栏。

## 3. 宿主 RPC（唯一数据来源）

- 路径：`POST/GET /api/gosoul/rpc`（兼容 `/api/go-katago/rpc`）。
- 已用：
  - `sync`、`navigate`、`play`、`setInfo`
  - `requestAnalysis`、`cancelAnalysis`
  - `engineStatus` / `engineStart` / `engineStop` / `engineRestart`
  - 事件：`snapshot`、`engineStatus`、`evaluation`、`reviewProgress`、`reviewDone`
- 复盘：`review` 已存在；`reviewProgress` 有阶段/进度；`reviewDone` 有关键手。
- 已知缺口（不要 UI 假造）：
  - `cancelAnalysis` 不取消复盘（HCR-5）；复盘取消按钮先禁用/标“待 HCR-5”。
  - 节点没有 `origin: original/research`（HCR-2）；研究分支隔离只能本会话内存。
  - 无规则列表 RPC（HCR-3）；UI 用 `RULES_OPTIONS`。
  - 引擎完整日志无 RPC（HCR-5）。

## 4. 当前复盘相关实现（临时/可替换）

- 三模式切换（复盘/研究/打谱）；打谱隐藏 AI。
- 候选颜色：一选青蓝 `#2aa7c9`、二选绿 `#2fa36b`、三选浅绿 `#8bd17c`。
- 着法质量：`classifyMoveLoss`：好手/俗手黄/疑问手棕/恶手红；当前手外圈着色。
- 「正解图」：`pvIndex=0` 常驻一选 PV。
- 「深入研究」：复盘 → 研究，当前节点不变，棋盘可落子（只增不改）。
- 这些是**临时最小实现**，Claude 可按涨棋网交互整体替换；保留纯函数/颜色常量即可。

## 5. 涨棋网式交互建议（供 Claude）

- 棋谱/手数列表是主轴：每手显示质量标签（一选/二选/三选/俗手/疑问/恶手）与损失目数。
- 棋盘 + 右侧/下方分析联动：点某一手 → 棋盘跳转 + 胜率曲线定位 + AI 推荐/变化。
- 「深入研究」从当前手进入研究分支，保留主线；研究树/返回主线清晰。
- 移动端优先：棋盘为主角，控制台为底部标签/抽屉；不做大面积 modal。
- 所有颜色/标签来自真实 `evaluation`/`reviewDone`，不写死“已连接”或假胜率。

## 6. 协作边界

- Claude 负责：复盘交互布局、棋谱列表、质量标签、深入研究流程、涨棋网式视觉。
- 本侧暂不再改复盘交互；如需要宿主字段（HCR-2/5）再提需求单，不直接改宿主。
- 冲突避免：若 Claude 整体重写 `plugin-ui/src/client.ts`，本侧只保留入口/棋盘/设置/分析基础，合并在一个分支处理。
