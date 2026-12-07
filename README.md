# 棋魂 GoSoul

[![CI](https://github.com/Leviathan916/dsh-katago-Go-coach/actions/workflows/ci.yml/badge.svg)](https://github.com/Leviathan916/dsh-katago-Go-coach/actions/workflows/ci.yml)

DeepSeekHorseshoes 生态的长期围棋 AI 工程：以 KataGo 为计算引擎，提供可独立运行的围棋核心服务与 DSH 插件集成。

> 棋魂 GoSoul：让 AI 成为你的围棋研究伙伴。

> 普世惠民，群星共济。

## 当前状态（v0.2 · M0 收口）

- **宿主与 UI 已拆成两个包**：`plugin-host`（工具 + RPC + 引擎，无前端）/ `plugin-ui`（空壳，交给 Claude）。
- **核心服务可独立运行**：`@gosoul/service-server` 提供 HTTP RPC + 事件流 + token 鉴权，不依赖 DSH。
- **契约 v1 已冻结**：`@gosoul/contracts`（BoardState / GameRecord / GameTree / AnalysisRequest / AnalysisResult / EngineStatus）。
- **真实 KataGo 1.18.2** 已在本机验证：启动、分析、取消、视角、退出。
- **测试**：`npm test` 207/207（mock 引擎）+ 真实引擎冒烟脚本。
- **M0 剩余**：无（LICENSE 已采用 MIT，git 仓库已初始化；推送远端需配置 remote）。

UI 正在重做（Claude）；当前 `plugin-ui` 只注册空实现，不会影响侧栏或宿主工具。

## 快速开始

要求：Node ≥ 20；KataGo 二进制、模型与 analysis.cfg 各一份。

```bash
npm install
npm run typecheck
npm test

# 无 KataGo 的 UI 开发服务（假引擎 + 真 HTTP/事件）
npm run mock:service          # http://127.0.0.1:34100/api/gosoul/rpc

# 纯前端 demo
npm run build:demo

# 可选：独立服务常驻（按需；容器没有 systemd）
cp configs/gosoul.example.json ~/.gosoul/gosoul.json  # 改成你的路径
GOSOUL_CONFIG=~/.gosoul/gosoul.json scripts/gosoul-service.sh start
scripts/gosoul-service.sh status

# 真实引擎冒烟
KATAGO_BIN=/path/katago KATAGO_MODEL=/path/model.bin.gz KATAGO_CFG=/path/analysis.cfg \
  node --import tsx scripts/smoke-katago.ts

# 构建 DSH 插件包
npm run build:bundles         # plugin-host/index.js + plugin-ui/{index,client}.js
```

## 目录

```
packages/
  contracts/         v1 契约 + JSON Schema
  go-core/           棋盘、规则、SGF、变化树、Game、EvalCache
  katago-service/    KataGo 进程/协议/队列/生命周期
  game-service/      单所有者门面：Game + Engine + Live + RPC
  service-server/    独立服务进程（HTTP/事件/token）
  rpc-client/        浏览器/Node 通用 RPC 客户端
  go-coach-bridge/   Agent 工具与证据约束
  go-board-ui/       棋盘/曲线/工作台
  dsh-adapter/       Cordis 生命周期薄适配
plugin-host/         DSH 宿主插件（无 client）
plugin-ui/           DSH UI 插件（空壳，Claude 实现）
docs/                架构、契约、UI API
```

## 文档

- [docs/charter.md](docs/charter.md)（章程摘要与执行口径）
- [docs/governance.md](docs/governance.md)（ADR / 语义化版本 / 交付清单）
- [docs/roadmap.md](docs/roadmap.md)（M0–M6 状态）
- [docs/adr/](docs/adr/)（架构决策记录）
- [CHANGELOG.md](CHANGELOG.md)
- [docs/plugin.md](docs/plugin.md)（插件功能、配置、数据副作用与 FAQ）
- [docs/architecture.md](docs/architecture.md)
- [docs/contracts.md](docs/contracts.md)
- [configs/gosoul.example.json](configs/gosoul.example.json)（独立服务配置模板）
- [docs/ui-api.md](docs/ui-api.md)（Claude 的 UI 接口）
- [UI_HANDOFF.md](UI_HANDOFF.md)（上一版 UI 交接与踩坑记录）

## 开发约定

- 棋规、坐标、视角、SGF、ownership 属于高风险区域，改动必须补测试。
- 分析结果必须可追溯（requestId / gameRevision / analysisRevision），旧结果不得覆盖新局面。
- 服务端校验贴目与规则，无法精确映射到 KataGo 的规则直接报错，不静默回退。
- 不得把未运行的测试描述为通过；mock 引擎测试 ≠ 真实 KataGo 验证。

## 路线图

- M0 架构冻结：基本完成（契约 v1、宿主/服务/UI 拆分；待 LICENSE/git）
- M1 引擎接入：已完成（真实 KataGo 验证）
- M2 围棋核心：已完成大部分（SGF/规则/棋树/评估契约）
- M3 工作台：UI 由 Claude 重做；宿主 API 已就绪
- M4 棋谱生态：未开始（野狐适配器只留接口）
- M5 AI 教练：基础工具已可用，解释层继续增强
- M6 开源发布：需补 LICENSE、CI、安装文档、截图

## 许可

本项目代码采用 **MIT License**（见 [LICENSE](LICENSE)）。
KataGo 本体（MPL-2.0）、模型权重与第三方平台数据遵循各自许可与使用条款，不随本项目重新授权。

## 参与

见 [CONTRIBUTING.md](CONTRIBUTING.md)。模型分工（DeepSeek / Claude / ChatGPT / KataGo）见项目章程；接口变更必须走审查与测试。
