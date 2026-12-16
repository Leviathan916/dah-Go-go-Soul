# 棋魂 · dah-Go-go Soul

> This project authorizes [DSH Plugin](https://dsh-plugin.org/) to list this repository and display its plugin information.
>
> GitHub 仓库：`dah-Go-go-Soul`（正式名）；包名与代码中的 `@gosoul/*` 保留为历史命名空间，不影响使用。

[![CI](https://github.com/Leviathan916/dah-Go-go-soul/actions/workflows/ci.yml/badge.svg)](https://github.com/Leviathan916/dah-Go-go-soul/actions/workflows/ci.yml)

> **把本地 KataGo 的专业分析能力接进对话。** 不用离开聊天，就能读盘、分析局面、复盘整局、研究变化。

棋魂（dah-Go-go Soul）是 DeepSeek Harness（DSH）的围棋分析插件，也是可独立运行的围棋服务。它解决三件事：

- **命令行门槛**：不必手敲 GTP / analysis 协议，Agent 直接调用本地引擎；
- **数据留在本机**：不依赖远程围棋分析服务，棋谱与分析不出设备；
- **结果可追溯**：每个评估带 `requestId / gameRevision / analysisRevision`，旧结果不会覆盖新局面。

![棋魂 GoSoul 工作台：棋盘、领地形势、候选着法、胜率与变化图](plugin-host/docs/screenshots/01-workbench.jpg)

<sub>复盘工作台：棋盘、棋手信息、胜率走势、候选着法与 AI 讲解。</sub>

## 界面展示

<table>
<tr>
<td width="50%">
<img src="plugin-host/docs/screenshots/02-review-report.jpg" alt="复盘报告：胜率走势、问题手与着手质量分布">
<br><sub>复盘报告：胜率走势、问题手与着手质量分布</sub>
</td>
<td width="50%">
<img src="plugin-host/docs/screenshots/03-global-problem-moves.jpg" alt="全局问题手：黑白双方、恶手/俗手/疑问手">
<br><sub>全局问题手：黑白双方、恶手 / 俗手 / 疑问手</sub>
</td>
</tr>
<tr>
<td width="50%">
<img src="plugin-host/docs/screenshots/04-move-commentary.jpg" alt="AI 讲解：证据、推荐变化与 PV">
<br><sub>AI 讲解：证据、推荐变化与 PV</sub>
</td>
<td width="50%">
<img src="plugin-host/docs/screenshots/05-rules-komi.jpg" alt="规则与贴目：中国 2002、日韩 6.5、让子与自定义">
<br><sub>规则与贴目：中国 2002、日韩 6.5、让子与自定义</sub>
</td>
</tr>
<tr>
<td width="50%">
<img src="plugin-host/docs/screenshots/06-home.jpg" alt="首页：当前棋局、KataGo 引擎与最近复盘">
<br><sub>首页：当前棋局、KataGo 引擎与最近复盘</sub>
</td>
<td width="50%">
<img src="plugin-host/docs/screenshots/07-library.jpg" alt="棋谱库：SGF 导入、链接导入与检索">
<br><sub>棋谱库：SGF 导入、链接导入与检索</sub>
</td>
</tr>
</table>

## 功能特性

- **棋盘读取**：当前手数、轮次、提子、分支、ASCII 棋盘、规则与贴目。
- **局面分析**：胜率、目差、候选着法、PV、领地热力，支持假设变化与访问数控制。
- **规则自适应**：导入 SGF 自动识别中国/日本/韩国规则；支持让先、让子、自定义贴目，并在工作台一键切换。
- **整盘复盘**：低访问数全盘扫描定位关键手，再对关键手深度重算，输出失误、推荐与证据。
- **变化研究**：把讨论中的变化写成棋谱树分支，支持创建、切换、比较。
- **本地引擎**：KataGo 子进程由插件管理；禁用插件即停止，不留下孤儿进程。
- **双形态**：既能作为 DSH 宿主插件，也能作为独立 HTTP 服务（`@gosoul/service-server`）。
- **契约稳定**：跨模块/跨进程使用 `@gosoul/contracts` v1，UI 与工具解耦。
- **Web 工作台**：首页 / 棋谱库 / 复盘 / 死活 / 我的，五页移动端导航；形势判断、死子标记、数子/数目切换。
- **死活训练**：内置示例题、自适应 Elo、错题间隔重复；支持本地 SGF、collections.json 分片与 Release 题库包。
- **棋谱链接导入**：已接入 **OGS 公开 SGF 接口** 与 **野狐 yehunewshare chessid**；野狐已完成端到端实测，OGS 受平台接口变化影响。GIB / NGF / JSON / 分享页 HTML 为实验性转换。所有导入都带 SSRF、DNS rebinding、5MB 与取消保护。
- **主干/分支**：第一子链为主干，分支摘要、回到最近主干、显式转主线。
- **Agent 工具**：除局面/分析/复盘/分支外，新增 `import_kifu_url`、`list_library_games`、`list_tsumego_packs`。

规则识别、让先/让子与自定义贴目详见 [docs/rules-auto-detect.md](docs/rules-auto-detect.md)。

## 快速开始

### 环境依赖

| 依赖 | 要求 |
| --- | --- |
| Node.js | ≥ 20（CI 使用 22） |
| KataGo | ≥ 1.12，已在 1.18.2 验证 |
| 模型权重 | 任意 KataGo `.bin.gz`（如 `g170-b6c96`） |
| analysis.cfg | KataGo Analysis Engine 配置 |
| DSH | Web profile（宿主插件形态） |

> ⚠️ **仓库不内置已验证的公网 KataGo/模型下载清单。** 安装器本身支持 `local` 与 `http(s)` 资源、SHA-256 与自检；「我的」页的一键部署使用配置里指定的本地 KataGo/模型源。未配置资源时，分析类工具会明确返回 `ENGINE_NOT_READY`，不会假装下载成功。

### 安装（DSH 社区版）

```bash
dsh plugin --profile web add github:Leviathan916/dah-Go-go-Soul
```

这会把宿主插件装进当前 profile；Web UI 可选，Release 里有单独离线包。安装后重启 DSH。

### 安装
```bash
git clone https://github.com/Leviathan916/dah-Go-go-Soul.git
cd dah-Go-go-Soul
npm install
npm run typecheck && npm test      # 288 项，mock 引擎，无需 KataGo
npm run build:bundles              # 生成 plugin-host/index.js 与 plugin-ui/client.js
```

把宿主插件加入 DSH profile（当前版本为本地 bundle）：

```bash
# 以 web profile 为例；路径按你的实际 checkout 调整
ln -s "$PWD/plugin-host" "$HOME/.dsh/profiles/web/node_modules/dsh-gosoul"
# 然后在 profile 的 package.json 中加入：
#   "dependencies": { "dsh-gosoul": "link:/path/to/gosoul/plugin-host" }
#   "dsh": { "profile": { "bundles": [ ..., "dsh-gosoul" ] } }
```

> 也可以使用独立服务形态，见下方「最小运行」。

### 配置引擎路径

在 profile 的 `cordis.patch.yml` 中加入（路径改成你的）：

```yaml
- id: gosoul-suite
  config:
    katago:
      executable: /path/to/katago
      modelPath: /path/to/model.bin.gz
      configPath: /path/to/analysis.cfg
      reportAs: BLACK
      defaultMaxVisits: 200
    live:
      maxVisits: 200
      debounceMs: 120
```

重启 DSH / App 后生效。

### 最小运行

**方式 A：在对话里用**

```text
分析当前局面
复盘这盘棋，重点看中盘
把这个变化存成新分支
```

**方式 B：独立服务（不依赖 DSH）**

```bash
cp configs/gosoul.example.json ~/.gosoul/gosoul.json   # 改成你的 KataGo 路径
GOSOUL_CONFIG=~/.gosoul/gosoul.json scripts/gosoul-service.sh start
scripts/gosoul-service.sh status
```

### 预期输出

`analyze_position` 的典型返回（已裁剪）：

```json
{
  "perspective": "黑方视角",
  "blackWinratePct": 49.6,
  "scoreLeadBlack": 0.1,
  "summary": "黑领先0.1目",
  "candidates": [
    { "rank": 1, "move": "R16", "winratePctBlack": 50, "scoreLeadBlack": 0.2, "visits": 16 },
    { "rank": 2, "move": "R4",  "winratePctBlack": 50, "scoreLeadBlack": 0.2, "visits": 16 }
  ]
}
```

独立服务健康检查：

```bash
curl -s http://127.0.0.1:34102/health
# {"ok":true,"state":"ready","version":"0.7.0-rc.1"}
```

## 一键部署 KataGo（Runtime Installer）

安装器支持本地资产与 `http(s)` Manifest 两种来源；下载、Range 续传、SHA-256、配置生成、引擎自检与注册都在 `@gosoul/deploy` 内完成。

> 补充：Tdsh/DSH 的「配置终端」里另有一键下载 KataGo 的入口，属于 App 侧能力；本仓库不否定、也不冒充该入口。本仓库提供的是可审计的 local/http(s) Manifest 安装器。

本仓库包含独立的 KataGo 部署系统（`@gosoul/deploy`），负责平台检测、Manifest、下载/校验、安装、配置生成、自检与注册。

### 本机资产一键安装（配置终端/脚本）

```bash
# 默认读取 /root/katago/katago 与 /sdcard/katago/g170-b6c96.bin.gz
./scripts/install-katago-local.sh

# 或指定资产
KATAGO_BIN=/path/katago KATAGO_MODEL=/path/model.bin.gz \
  ./scripts/install-katago-local.sh
```

脚本会生成真实 SHA-256 Manifest、安装到 `~/.gosoul/runtime/`、启动真实引擎做分析 + GTP 握手，并打印可直接粘贴的 profile 配置。

> 说明：仓库不附带可公开验证的 KataGo/模型 URL，也不会编造下载源。要联网一键下载，请用真实文件生成 Manifest（含 URL、size、sha256、license、provenance），再执行：
>
> ```bash
> node --import tsx packages/deploy/src/cli.ts install \
>   --engine engine.json --model model.json --dest ~/.gosoul/runtime
> ```
>
> 「我的」页的 `deployInstall` 当前从配置里的本地 `executable` / `modelPath` 生成 Manifest；联网下载需要走 CLI 或自行提供 Manifest 的部署入口。

详见 [docs/deploy/INSTALLATION.md](docs/deploy/INSTALLATION.md) 与 [docs/deploy/REPORT.md](docs/deploy/REPORT.md)。

## 配置说明

插件配置写在 profile 的 `cordis.patch.yml`（`id: gosoul-suite`）里；独立服务使用 `configs/gosoul.example.json`。

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `katago.executable` | string | `katago` | KataGo 二进制路径或 PATH 命令名 |
| `katago.modelPath` | string | —（必填） | 模型权重 `.bin.gz` |
| `katago.configPath` | string | —（必填） | `analysis.cfg` |
| `katago.reportAs` | enum | `BLACK` | 引擎汇报视角；输出统一换算为黑方视角 |
| `katago.defaultMaxVisits` | integer | `200` | 默认访问数上限 |
| `katago.healthCheckIntervalMs` | integer | `15000` | 健康检查间隔；`0` 关闭 |
| `katago.autoStart` | boolean | `true` | 插件加载时自动启动引擎 |
| `coach.analyzeVisits` | integer | `200` | 单点分析默认访问数 |
| `coach.quickVisits` | integer | `50` | 复盘阶段一扫描访问数 |
| `coach.deepVisits` | integer | `600` | 复盘阶段二深度重算访问数 |
| `coach.topN` | integer | `5` | 工具返回候选数 |
| `coach.keyMoves` | integer | `8` | 复盘关键手数量 |
| `coach.pvLength` | integer | `8` | PV 长度 |
| `live.maxVisits` | integer | `200` | 实时分析访问数 |
| `live.debounceMs` | integer | `120` | 翻谱防抖（毫秒） |
| `live.topN` | integer | `8` | 实时候选数 |
| `live.includeOwnership` | boolean | `true` | 是否计算领地 |
| `live.partialEverySec` | number | `0.5` | 搜索中途回报间隔（秒），`0` 关闭 |
| `autoAnalyze` | boolean | `true` | 翻谱/落子是否自动请求分析 |
| `komi` | number | `7.5` | 新棋盘默认贴目 |
| `initialSgf` | string | `""` | 启动时载入的 SGF |
| `host` / `port` | string / integer | `127.0.0.1` / `0` | 独立服务监听地址与端口（`0` 自动分配） |
| `tokenFile` | string | `~/.gosoul/token` | 独立服务 Bearer token 文件（0600） |

> 规则只接受能精确映射到 KataGo 的 `chinese / japanese / tromp-taylor`；其它规则会明确报错，不静默回退。

## 开源状态与协议

- **许可证**：MIT，见 [LICENSE](LICENSE)。版权所有 (c) 2026 DeepSeekHorseshoes。
- **版本**：0.7.0-rc.1 预发布候选（Foundation）。未完成的能力（多棋局宿主边界、分支生命周期、Fox 真实分享页、Human SL 等）作为后续版本更新，不作为本版本的既成承诺。
- **第三方**：KataGo（MPL-2.0）、模型权重、DSH、MakaGO/题库数据分别遵循自身许可；本项目不重新授权，也不在本仓库分发 KataGo/模型/MakaGO 原始题集。详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- **安全问题**：请按 [SECURITY.md](SECURITY.md) 私下报告，不要公开提交可复现的漏洞。
- **贡献**：见 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。
- **内置死活题**：仅作为开箱自检示例，不是职业题库；高段/海量训练请导入用户有权使用的 MakaGO 题集。

## 与上游项目的关系

- **KataGo**：本项目的计算引擎，遵循 **MPL-2.0**。GoSoul 不修改、不重新分发 KataGo 二进制；请从 [KataGo 官方仓库](https://github.com/lightvector/KataGo) 获取，并遵循其许可证。
- **模型权重**：如 `g170-b6c96` 等由 KataGo 社区发布，使用前请确认模型自身的许可与使用条款；本项目不分发模型文件。
- **DeepSeek Harness (DSH)**：插件宿主与 Agent 运行时，遵循其自身许可证。
- GoSoul 与上述项目**没有隶属关系**；感谢 KataGo 作者与社区，让本地围棋 AI 成为可能。

## 许可证

本项目代码采用 **MIT License**，见 [LICENSE](LICENSE)。

KataGo、模型权重、第三方平台数据与 DSH 分别遵循各自许可证，不随本项目重新授权。

---

- 部署系统：[架构](docs/deploy/ARCHITECTURE.md) · [安装](docs/deploy/INSTALLATION.md) · [平台支持](docs/deploy/PLATFORM_SUPPORT.md) · [可复现性](docs/deploy/REPRODUCIBILITY.md) · [工程报告](docs/deploy/REPORT.md)
- 架构：[docs/architecture.md](docs/architecture.md)
- 插件说明：[docs/plugin.md](docs/plugin.md)
- 接口契约：[docs/contracts.md](docs/contracts.md)、[docs/ui-api.md](docs/ui-api.md)
- 桌面设计：[docs/desktop-workbench.md](docs/desktop-workbench.md) / [HTML 版本](docs/desktop-workbench.html)
- 路线图：[docs/roadmap.md](docs/roadmap.md)
- 变更记录：[CHANGELOG.md](CHANGELOG.md)
