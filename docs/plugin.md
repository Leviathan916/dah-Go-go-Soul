# DSH 插件说明（dsh-gosoul）

> 面向插件使用者的功能说明；架构细节见 [architecture.md](architecture.md)，接口见 [ui-api.md](ui-api.md)。

## 它做什么

棋魂（dah-Go-go Soul）：让 AI 成为你的围棋研究伙伴。

`dsh-gosoul` 是棋魂的 **DSH 宿主插件**，把本地 KataGo 的能力接进对话 Agent：

| 工具 | 用途 |
| --- | --- |
| `get_current_board_state` | 读取当前棋局：手数、轮次、提子、棋谱分支、ASCII 棋盘、规则/贴目 |
| `analyze_position` | 分析当前局面或假设变化：胜率、目差、候选点、PV、领地 |
| `batch_review_game` | 整盘复盘：浅层扫描定位关键手 → 深度重算，给出失误与推荐 |
| `apply_variation_branch` | 把讨论中的变化写回棋谱树（新分支） |
| `review_evaluation_report` | 把评估报告整理成教练视图与证据链（不重算数字） |
| `import_kifu_url` | 已接入 OGS 公开 SGF 接口与野狐 chessid；野狐已实测，OGS 依赖平台接口。直链 SGF/GIB/NGF/分享页为实验性。带 SSRF、5MB、取消保护 |
| `list_library_games` | 列出本机棋谱库（最多 50 条） |
| `list_tsumego_packs` | 列出通过安装器装好的离线死活题库 |

宿主同时提供 `/api/gosoul/rpc`（及兼容的 `/api/go-katago/rpc`）给独立 UI 或脚本使用；UI 是可选的另一个包（`dsh-gosoul-ui`）。

## 在 DSH 里怎么用

1. 安装并启用 `dsh-gosoul`；
2. 在对话里直接说：
   - "分析当前局面"
   - "用 1000 visits 分析一下"
   - "复盘这盘棋，重点看中盘"
   - "把刚才讨论的变化存成新分支"
3. Agent 调用上述工具，返回结构化数据 + 可读摘要。

不需要打开任何界面。前端插件只影响可视化工作台，与工具无关。

## 一键部署

安装器支持 `local` 与 `http(s)` 资源，并做 SHA-256、配置生成与引擎自检。宿主 App 的「配置终端」另有一键下载 KataGo 的入口，属于 App 侧能力；本仓库不否定、不冒充它。当前两条仓库内路径：

- 配置终端/脚本：`./scripts/install-katago-local.sh`，从本机 KataGo 与模型生成 Manifest 并安装；
- CLI 联网：准备带真实 URL/size/sha256/license 的 Manifest，执行
  `node --import tsx packages/deploy/src/cli.ts install --engine engine.json --model model.json --dest ~/.gosoul/runtime`。

「我的」页的一键部署使用配置里的本地 `executable` / `modelPath` 生成 Manifest；仓库不内置公网下载清单，也不会假装下载成功。详见 [deploy/INSTALLATION.md](deploy/INSTALLATION.md)。

## 配置

插件配置在 profile 的 `cordis.patch.yml`（bundle 自带默认值可覆盖）：

```yaml
katago:
  executable: /path/to/katago          # KataGo 二进制
  modelPath: /path/to/model.bin.gz     # 模型权重
  configPath: /path/to/analysis.cfg
  reportAs: BLACK
  defaultMaxVisits: 200
coach: {}                               # analyzeVisits/quickVisits/deepVisits/topN/keyMoves/pvLength
live: { maxVisits: 200, debounceMs: 120 }
autoAnalyze: true
komi: 7.5
initialSgf: ''
```

- 规则支持 `chinese / japanese / tromp-taylor`；导入 SGF 时按 `RU/HA/AB/PL/KM` 自动识别，韩国规则底层映射 `japanese` 并保留展示/导出。
- 支持让先、让子、自定义贴目；详见 [rules-auto-detect.md](rules-auto-detect.md)。
- 默认中国规则按《中国围棋竞赛规则（2002 年版）》：贴 3¾ 子（7.5 目）、数子法、双方活棋之间的空点各半、禁止全局同形再现。详见 [chinese-rules-2002.md](chinese-rules-2002.md)。
- 分析结果统一为**黑方视角**：`winrate` 是黑胜率，`scoreLead > 0` 表示黑领先。

## 数据与副作用

- 配置完整时，插件加载会启动一个**本地 KataGo 子进程**；禁用插件时停止（`ctx.effect` 清理）。
- 仓库不内置已验证的公网 KataGo/模型 Manifest；安装器支持 local/http(s) 来源，但需要用户提供真实资源或清单。
- 引擎日志与棋局状态只在本机；只有明确调用 `import_kifu_url` 时，才会访问用户提供的公网棋谱链接。
- 链接导入不会使用 Cookie、登录态或绕过验证码；私密分享页会明确失败。
- 模型文件、KataGo 本体与第三方数据各按自己的许可证。
- 不需要 UI 也能工作；UI 加载失败/被禁用不影响工具。

## 常见问题

- **工具报 `ENGINE_NOT_READY`**：检查 `katago.executable/modelPath/configPath` 是否存在，且引擎能启动。
- **规则报 `RULES_UNSUPPORTED`**：当前规则不在精确映射列表，换规则或提交支持的组合。
- **分析很慢**：手机端优先 CPU；调低 `maxVisits`/`deepVisits`，或检查模型大小。
- **插件禁用后仍有引擎？** 旧版本问题；0.2+ 用 `ctx.effect` 清理，若复现请带日志提 issue。

## 相关文件

- 宿主包：`plugin-host/`（图标 `icon.svg`，详情 `locale/*.json` + `docs/DETAIL*.md`）
- UI 包：`plugin-ui/`（Web 工作台，独立可禁用）
- 独立服务：`@gosoul/service-server`（不依赖 DSH）
