# 棋魂 GoSoul · 全产品生态 UI 设计规范（v2.0）

- 仓库基线：`f5ea0e5`
- 范围：`plugin-ui/src/**`、`docs/**`、`reports/**`
- 目标：在**不破坏现有功能与宿主契约**的前提下，将棋魂从“棋盘+控制台插件”重构为**涨棋网式完整围棋产品生态（首页 / 棋谱库 / 复盘 / 我的）**。

---

## 1. 信息架构（IA）与页面清单

### 1.1 顶层导航（DSH 主面板 `gosoul` 内部）
- **移动端（`< 900px` 或 `uiMode === 'mobile'`）**：底部固定 4-Tab 半透明磨砂导航栏（`首页` | `棋谱库` | `复盘` | `我的`）。
- **桌面端（`>= 900px` 且 `uiMode === 'desktop'`）**：左侧窄导航 Rail（`72px–168px`）+ 右侧内容区。

| 顶层页面 | 核心职责 | 对应后端 RPC / 数据源 |
| :--- | :--- | :--- |
| **首页 (`home`)** | 继续上次、快速开始、引擎状态、最近报告、成长占位、训练（规划中） | `sync` / `snapshot` / `engineStatus` / `deployStatus` / `libraryList` / `reviewReport` 缓存 |
| **棋谱库 (`library`)** | 搜索、来源筛选（全部/复盘/打谱）、排序（最近/手数）、导入、原子打开、删除 | `libraryList` / `libraryOpen({ id, restore: 'start' })` / `libraryDelete` / `loadSgf` |
| **复盘 (`review`)** | 棋盘主舞台 + 手数条 + 模式切换（复盘/研究/打谱）+ 分段控制台（分析 / 复盘报告 / 笔记与分支） | `navigate` / `play` / `requestAnalysis` / `cancelAnalysis` / `reviewReport` / `cancelReviewReport` / `librarySave` / `exportSgf` |
| **我的 (`mine`)** | 引擎启停重启、一键部署/修复、规则贴目设置、移动/桌面布局切换、实验性声明与诊断 | `engineStatus` / `engineStart` / `engineStop` / `engineRestart` / `deployStatus` / `deployInstall` / `setInfo` |

---

## 2. 组件树

```text
Workbench (plugin-ui/src/client.ts)
├── TopBar (安全顶距避让 DSH 悬浮挂件 · 棋魂 Logo · 引擎状态灯 · 主干/分支占位 · 关闭 ×)
├── DesktopRail (桌面端左侧导航)
├── PageRouter
│   ├── HomePage (plugin-ui/src/home-page.ts)
│   │   ├── ContinueCard (当前棋局缩略状态 + 一键进入复盘)
│   │   ├── QuickActionsCard (新建棋局 / 导入 SGF / 打开棋谱库)
│   │   ├── EngineSummaryCard (KataGo 连接态 + 一键前往我的/部署)
│   │   ├── RecentReportCard (最近复盘棋力区间 + 实验/未校准 badge)
│   │   └── GrowthAndTrainingNotice (明确标注“暂无历史趋势”与“训练规划中”，绝不伪造)
│   ├── LibraryPage (plugin-ui/src/library-page.ts)
│   │   ├── SearchFilterBar (关键词 + 全部/复盘/打谱 + 最近/手数排序 + 导入按钮)
│   │   └── LibraryList (缩略信息卡 + 加载态打开 + 删除确认 + 空状态引导)
│   ├── ReviewWorkspace (plugin-ui/src/client.ts)
│   │   ├── BoardStage (模式切换 + 19/13/9 棋盘 + 手数进度 + 导航 + 快捷保存/导出)
│   │   └── ConsoleTabs
│   │       ├── LiveAnalysisTab (胜率/目差/visits · 1–5 候选 · 正解图 · 深入研究 · 自动分析/取消)
│   │       ├── ReviewReportPanel (plugin-ui/src/review-report-panel.ts)
│   │       │   ├── PhaseSliceTabs (全盘/布局/中盘/官子)
│   │       │   ├── QualityDistributionBars (六档黑/白柱状分布，只读 report)
│   │       │   ├── StrengthBadgeCard (rankRange + 实验/未校准 badge)
│   │       │   ├── KeyMoveJumpList (点击跳手)
│   │       │   └── CaveatsCard (allowMoves 缺失 / 同根 / 未校准说明)
│   │       └── NotesAndBranchTab (当前节点注释 + 主干/分支锚点占位 + 回到主干)
│   └── MinePage (plugin-ui/src/mine-page.ts)
│       ├── EngineControlCard (启动/停止/重启 + 版本/模型/后端)
│       ├── DeployCard (deployStatus + deployInstall 一键安装/修复)
│       ├── RulesAndKomiCard (贴目 ±0.5 + 规则选择 + 应用/还原)
│       ├── LayoutModeCard (移动单栏 / 桌面双栏)
│       └── ExperimentalDisclaimerCard (实验/未校准声明 · Human SL 隐藏)
└── MobileBottomNav (移动端底部 4-Tab 玻璃导航栏)
```

---

## 3. 移动与桌面布局方案

- **移动端（`360–430px`）**：
  - 单列纵向流，`overflow-x: hidden`，底部留出 `72px` 避免被底部导航栏遮挡，顶部留出安全边距避免被 DSH 悬浮挂件遮挡。
  - 所有核心按钮高度 `>= 40px`。
- **桌面端（`>= 900px` 且 `uiMode === 'desktop'`）**：
  - 顶层：`180px` 左侧固定 Rail + `minmax(0, 1fr)` 主内容区。
  - 复盘页内：`minmax(0, 1fr)` 棋盘主舞台 + `380–400px` 右侧独立滚动控制台。

---

## 4. 视觉与数据契约红线

- **壁纸透出**：根节点 `background: transparent`，卡片使用 `rgba(15, 23, 42, 0.72)` + `backdrop-filter: blur(12px)`。
- **不伪造能力**：不做假对弈、假题库、假成长曲线、假会员；Human SL 继续隐藏；棋力未校准时固定标 `实验/未校准`。
- **只消费 RPC**：不在 UI 重算损目、六档、吻合度或棋力。
