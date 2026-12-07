# DSH × KataGo 围棋插件体系 · 集成指南

> 状态说明（请先读）：核心逻辑已用 **mock KataGo**（`packages/katago-service/test/fixtures/mock-katago.mjs`，按 Analysis Engine 协议收发 JSON-lines）和 81 项测试验证，UI 已在 headless Chromium 中实测。**尚未对真实 KataGo 二进制运行**——请先跑 `scripts/smoke-katago.ts`（见 §8）。**Cordis / DSH 的 Context API 形状是按 Cordis 公开约定假设的**，全部集中在 `packages/dsh-adapter`，见 §5。

## 1. 目录结构与依赖

```
dsh-go-katago/
├─ INTEGRATION_GUIDE.md
├─ package.json            # npm workspaces；scripts: test / typecheck / build:demo
├─ tsconfig.json           # paths: @dsh-go/* → packages/*/src
├─ scripts/
│  ├─ smoke-katago.ts      # 真实 KataGo 冒烟测试（需本机 KataGo）
│  └─ build-demo.mjs       # esbuild 打包 UI 演示
└─ packages/
   ├─ dsh-adapter/         # 唯一接触 Cordis 约定的地方（provideService / getLogger / 配置合并）
   ├─ go-core/             # SGF 分支树 · 规则引擎 · Game 响应式状态 · EvalCache（无任何依赖）
   ├─ katago-service/      # Analysis Engine 客户端：进程生命周期 + 请求队列/取消/节流
   ├─ go-coach-bridge/     # LLM 工具 Schema + 处理函数 + SKILL.md
   ├─ go-board-ui/         # 纯 TS + SVG 组件（棋盘/曲线/模式条/工作台），demo/ 里有可直接打开的演示
   └─ go-suite/            # 总入口：装配以上各包，并提供实时分析控制器
```

```mermaid
graph LR
  core[go-core]
  adapter[dsh-adapter]
  svc[katago-service] --> core
  svc --> adapter
  bridge[go-coach-bridge] --> core
  bridge --> svc
  bridge --> adapter
  ui[go-board-ui] --> core
  suite[go-suite] --> core & svc & bridge & ui & adapter
```

设计要点：**UI 不依赖引擎**（只依赖 `go-core` 的 `Evaluation` 类型，通过 `WorkbenchHost` 回调向宿主要分析）；**教练桥只依赖 `AnalysisEngine` 接口**，可用任意假引擎测试；所有评估统一为 **黑方视角**（`winrate` = 黑胜率，`scoreLead > 0` = 黑领先）。

## 2. 快速开始

```bash
npm install
npm run typecheck
npm test                  # 81 项，使用 mock KataGo，无需真实引擎
npm run build:demo        # 然后用浏览器打开 packages/go-board-ui/demo/index.html
KATAGO_BIN=… KATAGO_MODEL=… KATAGO_CFG=… node --import tsx scripts/smoke-katago.ts
```
Node ≥ 20。源码直接以 `.ts` 形式导出（`exports` 指向 `src/index.ts`），由 DSH 的 tsx/esbuild 消费；如需发布 npm 包请自行加构建步骤。

## 3. 各模块入口与暴露的服务方法

### 3.1 `@dsh-go/katago-service`
Cordis 入口：`apply(ctx, config)`，注册服务 **`ctx.katago`**（`KataGoEngine`）。也可脱离 Cordis：`new KataGoEngine(config)`。

| 方法 / 属性 | 说明 |
|---|---|
| `start()` / `stop()` / `restart()` / `dispose()` | 生命周期。`stop()` 依次：关闭 stdin（KataGo 收到 EOF 自行退出）→ SIGTERM → SIGKILL；父进程 `exit` 时同步 SIGKILL，防孤儿 |
| `health()` | 发 `query_version`，返回 `{version, gitHash, latencyMs, inFlight, pending, restarts}` |
| `analyze(spec, opts)` | 分析 `spec` 走完全部着法后的局面，返回 `Evaluation` |
| `analyzeTurns(spec, turns, opts)` | **一次查询**分析多个局面（整盘复盘），`onTurn` 逐个回调进度 |
| `state` / `pid` / `queue` / `stats` | `stopped｜starting｜ready｜restarting｜stopping｜failed`；队列与计数 |
| 事件 `on('state'｜'log'｜'restart'｜'stderr')` | 状态变化、日志、重启、引擎 stderr 行 |

`AnalyzeOptions`：`maxVisits`、`includeOwnership`、`analysisPVLen`、`topN`、`priority`、**`lane`**（同 lane 后来者胜，旧请求排队中直接丢弃、在途则发 `terminate`）、`debounceMs`、`signal`（AbortSignal）、`timeoutMs`、`reportDuringSearchEvery` + `onPartial`（搜索中途结果）。

行为约定：
- 崩溃：在途查询（幂等）自动重发，最多 `maxAttempts` 次；`restartWindowMs` 内重启超过 `maxRestarts` 次进入 `failed` 并拒绝所有查询；周期性健康检查连续 2 次失败视为卡死并强杀重启。
- 错误统一为 `KataGoError`，`code` ∈ `CANCELLED｜SUPERSEDED｜TIMEOUT｜STOPPED｜ENGINE_CRASHED｜ENGINE_NOT_READY｜START_FAILED｜QUERY_ERROR｜PROTOCOL｜CONFIG`；`isCancelled(e)` 可判断是否应静默忽略。
- 引擎汇报视角由本服务通过 `-override-config reportAnalysisWinratesAs=…` 强制指定（默认 `BLACK`），并对胜率、目差、ownership、候选点统一换算为黑方视角；畸形响应只让对应查询以 `PROTOCOL` 失败，不影响引擎。

### 3.2 `@dsh-go/go-core`
无 Cordis 入口（纯库）。核心类 **`Game`**：

| 分类 | 方法 |
|---|---|
| 创建/载入 | `Game.create({size?, komi?, handicap?, rules?})`、`Game.fromSgf(text)`、`game.loadSgf(text)`（**就地**替换，Game 身份不变，失败不改动状态）、`game.toSgf()`、`decodeSgfBytes(bytes)`（按 `CA[]` 处理 GBK/GB2312 等中文棋谱编码） |
| 状态订阅 | `subscribe(fn)`、`getSnapshot()`（版本不变则引用不变，可直接接 `useSyncExternalStore`）：`board[y][x]`、`moveOrder`、`lastMove`、`nextPlayer`、`captures`、`koPoint`、`path`、`line`（含每手评估，曲线用）、`tree`、`variations`、`evaluation` |
| 导航 | `selectNode(id)`、`goToMove(n)`、`next(variation?)`、`prev()`、`goToStart()`、`goToEnd()` |
| 编辑 | `play(point, color?)`（校验规则；相同着法复用已有节点）、`addBranch(fromId, moves, {comment?, name?, select?})`（原子写入分支，任一手非法则整体不生效）、`deleteNode`、`promoteVariation`、`setComment`、`setMarkers`、`setInfo` |
| 给引擎 | `exportPosition(node?)` / `exportLine()` → `PositionSpec`（含 `nodeIds`，把引擎的第 k 手结果对应回棋谱节点） |
| 评估缓存 | `game.evalCache`（`get/set/subscribe`；访问数更高者覆盖，搜索中途结果不会覆盖最终结果） |

SGF：完整分支树；`C`、`TR/SQ/CR/MA/LB`、`AB/AW/AE/PL` 结构化保留，其余未知属性原样往返；支持 `SZ[w:h]`、压缩点列表 `aa:cc`、根节点带着法、`[tt]`/`[]` 虚着、截断文件、一文件多局（`parseSgfAll`）；解析/序列化均为迭代实现（3000 手测试通过）。规则：提子、禁自杀、**简单劫**、标准让子（2–9 子）、手数跳转。

### 3.3 `@dsh-go/go-coach-bridge`
Cordis 入口：`apply(ctx, config)`，依赖 `ctx.katago`、`ctx.goGame`，注册 **`ctx.goCoach`**。脱离 Cordis：`createGoCoachTools({game, engine, defaults?})`。

- `tools.definitions`（JSON Schema）、`tools.asOpenAITools()`（OpenAI/DeepSeek function-calling 格式）。
- `tools.call(name, args, {signal?, onProgress?})`：**永不抛异常**，返回 `{ok:true,data}` 或 `{ok:false,error:{code,message,details?}}`；参数先经 JSON Schema 校验（字符串形式的 JSON 参数也接受）。`toolResultToText(result)` 序列化给 LLM。
- 四个工具：`get_current_board_state`、`analyze_position`（支持 `moves` 假设着法、`maxVisits`）、`batch_review_game`（阶段一 `quickVisits` 全盘扫描 → 阶段二对损失最大的 `keyMoves` 手用 `deepVisits` 重算；结果写回 `evalCache`，曲线与热力圆自动更新）、`apply_variation_branch`。
- 错误码：`INVALID_ARGUMENTS｜INVALID_MOVE｜NOT_FOUND｜NO_MOVES｜CANCELLED｜UNKNOWN_TOOL｜ENGINE_*｜INTERNAL`。
- `SKILL.md`：教 Agent 如何结合 `scoreLead/winrate/ownership` 用围棋语言讲解。**请把它放进 DSH 的 skill 目录**；工具描述里已写明视角约定。

### 3.4 `@dsh-go/go-board-ui`
无服务；浏览器端调用 `new GoWorkbench({container, game, host?, mode?, theme?})`（或由套件的 `ctx.goWorkbench.mount(el)` 创建）。
- `GoWorkbench`：`setMode('review'｜'research'｜'kifu')`、`getMode()`、`destroy()`；键盘：← → 翻手，Home/End，PageUp/PageDown 跳 10 手，↓ 进入第二变化。
- 复盘：不可落子，显示候选热力圆（胜率/目差标注，悬停预览 PV）、曲线、关键失误列表；研究：点棋盘落子创建分支并自动请求分析；打谱：隐藏 AI，点棋盘“猜下一手”（`KifuGuessSession` 统计命中与 AI 名次）。
- 单独可用的部件与纯函数：`BoardView`、`ChartView`、`renderBoardSvg`、`renderChartSvg`、`chartModel`、`candidateViews`、`KifuGuessSession`（渲染函数不依赖 DOM，可在 Node 里单测）。
- 曲线点击/拖动跳转：`xToIndex` + `game.selectNode(line[i].id)`。
- `WorkbenchHost`（宿主实现）：`requestAnalysis({nodeId, reason, mode})`、`requestReview()`、`cancelAnalysis()`。

### 3.5 `@dsh-go/go-suite`
总入口 `apply(ctx, config)`：依次装配 `katago-service` → `ctx.goGame`（共享 `Game`）→ `go-coach-bridge` → **`ctx.goWorkbench`**（`{ live, mount(container, {mode?, theme?}) }`）。`LiveAnalysisController` 把“UI 需要这个局面的评估”翻译成引擎请求：`lane:'live'` + 防抖，快速翻谱只会真正分析最后一手；中途结果与最终结果都写入 `evalCache`。无 Cordis 时用 `createGoSuite({engine, game?})`。

## 4. 服务一览（DSH 运行时里会出现的）

| 服务名 | 类型 | 提供者 |
|---|---|---|
| `ctx.katago` | `KataGoEngine`（实现 `AnalysisEngine`） | katago-service |
| `ctx.goGame` | `Game`（SGF 树 + 评估缓存） | go-suite |
| `ctx.goCoach` | `GoCoachTools` | go-coach-bridge |
| `ctx.goWorkbench` | `{ live, mount }` | go-suite |

## 5. 需要 DSH 运行时提供 / 确认的东西

**A. Cordis 约定（`packages/dsh-adapter/src/index.ts`，唯一需要对照 DSH 实际 API 的文件）**
- `ctx.provide(name)` 声明服务 → `ctx.set(name, value)` 赋值（返回注销函数）；缺失时退化为 `ctx[name] = value`。
- `ctx.on('dispose', fn)`：插件卸载时调用，用于优雅停止 KataGo。
- `ctx.logger(name)`（可选）。
- 插件模块形状：导出 `name`、`inject`（Cordis v4）与 `using`（v3）、`Config`（**JSON Schema**，DSH 如要求 schemastery/zod，在此包一层）、`apply`。
- 依赖声明：go-coach-bridge `inject: ['katago','goGame']`。

**B. UI 挂载点**
- 一个浏览器侧 DOM 容器（宽度建议 ≥ 320px，高度自适应；组件内部是两列网格，窄屏自动单列）。调用 `ctx.goWorkbench.mount(el, {mode, theme})`，卸载时 `workbench.destroy()`。
- 主题：默认跟随 `prefers-color-scheme`，也可 `theme:'light'|'dark'`；或覆盖 CSS 变量 `--gw-bg --gw-panel --gw-ink --gw-muted --gw-line --gw-accent --gw-accent-ink --gw-warn --gw-bad --gw-wood --gw-wood-line`。
- 组件会往 `<head>` 注入一个 `<style data-gw>`；若 DSH 有严格 CSP，请允许内联样式或自行引入 `STYLES` 常量。
- **进程边界**：`katago-service` 需要 Node（`child_process`），UI 需要浏览器。若 DSH 的服务端与前端分属两个进程，**棋局状态同步没有实现**——需要 DSH 提供 RPC/事件通道，同步 `game.toSgf()` 与 `evalCache` 条目（`Evaluation` 是纯 JSON，可直接序列化）。同进程（如 Electron）则直接共享对象即可。

**C. Agent 工具注册**
- 把 `ctx.goCoach.asOpenAITools()` 注册进 Agent 工具表；收到调用时 `ctx.goCoach.call(name, args, {signal, onProgress})`，把 `toolResultToText(result)` 作为 tool message 回给模型。长耗时的 `batch_review_game` 请把 `onProgress({phase:'scan'|'deepen', done, total})` 接到进度条，并把用户“停止”接到 `signal`。
- 复制 `packages/go-coach-bridge/SKILL.md` 到 DSH 的 skill 目录。

**D. 文件与持久化**
- SGF 打开/保存：由 DSH 提供文件选择与读写；读入字节后 `decodeSgfBytes(bytes)` → `ctx.goGame.loadSgf(text)`；保存用 `ctx.goGame.toSgf()`（AI 写入的分支与注释一并保存）。

**E. 配置项（`katago` 段，对应 `KATAGO_CONFIG_SCHEMA`）**

| 键 | 默认 | 说明 |
|---|---|---|
| `executable` | `katago` | 可执行文件路径或 PATH 中的命令 |
| `modelPath` ✱ | — | 模型 `.bin.gz` |
| `configPath` ✱ | — | `analysis.cfg` |
| `autoStart` | `true` | 插件加载时自动启动（配置不全时只记日志，不抛错） |
| `prefixArgs` / `extraArgs` | `[]` | 包装启动（`wsl.exe`、docker 等）/ 追加参数 |
| `overrides` | `{}` | `-override-config` 键值，如 `numSearchThreads` |
| `reportAs` | `BLACK` | 强制汇报视角；输出始终归一为黑方视角 |
| `startupTimeoutMs` | 180000 | 首次启动可能做 GPU 调优，较慢 |
| `healthCheckIntervalMs` / `healthTimeoutMs` | 15000 / 5000 | 0 = 关闭周期检查 |
| `maxRestarts` / `restartWindowMs` / `restartBackoffMs` | 3 / 60000 / 500 | 崩溃重启策略 |
| `maxInFlight` | 4 | 同时发给 KataGo 的查询数，其余本地排队（可零成本取消） |
| `maxAttempts` | 2 | 崩溃时同一查询最多发送次数 |
| `defaultMaxVisits` / `defaultPVLen` | 200 / 15 | 默认搜索量 / 变化图长度 |

其余：`coach`（`analyzeVisits/quickVisits/deepVisits/topN/keyMoves/pvLength`）、`live`（`maxVisits/debounceMs/partialEverySec/includeOwnership/topN`）、`initialSgf`。

## 6. 创造模式接管建议
1. 在 `dsh-adapter` 里对照 DSH 的真实 Context 修正 `provideService`/`getLogger`（若 DSH 已有等价工具，改成薄封装即可）。
2. 用 `go-suite` 的 `apply` 作为唯一插件入口；三个子模块也各自导出 `apply`，可按需单独挂载。
3. 前端宿主把 `ctx.goWorkbench.mount` 放到一个面板里；Agent 侧注册 §3.3 的工具与 SKILL。
4. 先跑 §8 的冒烟测试，再接 UI。

## 7. 已知限制 / 下一步
- **未对真实 KataGo 验证**。依据 KataGo 的 Analysis Engine 文档编写；需要在你的版本上确认：`-override-config` 参数名、`reportAnalysisWinratesAs` 对 `scoreLead`/`ownership` 的符号约定、`query_version` 动作、stderr 就绪行（含 "ready to begin handling requests"，另有对 `query_version` 探针应答的兜底）、`terminate` 之后迟到响应的处理（已按“丢弃未知 id”实现）。
- 劫：只做**简单劫**；超级劫由 KataGo 按规则判，非法着法会以 `QUERY_ERROR` 返回。
- UI 暂无：键盘落子、注释/标记编辑、分支树面板（`snapshot.tree` 已备好数据）、局部放大。
- 单引擎实例；多 GPU/多引擎调度未做。
- 复盘“关键手”按目差损失排序，阈值（1/3/6 目）在 `review.ts` 的 `THRESHOLDS`，可按棋力调整。

## 8. 测试
- `npm test`：go-core（SGF/规则/Game）、katago-service（协议、进程、队列、取消、崩溃重启、卡死检测、启动失败、多视角归一）、coach-bridge（四个工具端到端 + 复盘算法）、go-board-ui（渲染/热力/曲线/打谱逻辑）、go-suite（实时分析顶替、Cordis 入口与卸载）。
- Mock KataGo 的确定性设定：第 9 手（黑）造成 −7.5 目、第 20 手（白）造成 +6 目，用于断言复盘能找到恶手；环境变量 `MOCK_CRASH_ONCE_FILE / MOCK_CRASH_ALWAYS / MOCK_HANG_ONCE_FILE / MOCK_START_DELAY_MS / MOCK_PARTIAL_BAD` 可注入崩溃、卡死、慢启动、畸形响应。
- 真实引擎：`scripts/smoke-katago.ts`（启动、健康检查、开局/逐手分析、取消、优雅退出，并检查视角与字段口径）。
