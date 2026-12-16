# Changelog

## [0.7.0-rc.1] — 2026-12-16

### Added

- 版本统一为 `0.7.0-rc.1`（Foundation 预发布候选）。
- 发布文档：RELEASE-NOTES、INSTALL、UPGRADE、KNOWN-ISSUES、DISCLAIMER、THIRD_PARTY_NOTICES.md。

### Fixed

- `cancelAll` RPC dispatch 缺失（曾返回未知 RPC type）。
- `cancelAll` 重复取消/无任务/已完成分析误报取消成功；只统计本次新中止的 controller。
- `LiveAnalysisController` 正常完成/失败后未清 controller；旧任务迟到结算不得清掉新 controller。
- `ReviewReportService` 对已中止任务重复报告取消成功，同时保留任务结算前 busy 保护。
- 原有跨局一致性、可靠导航、自动分析等既有修复保留并回归通过。

### Compliance

- 修正 KataGo v1.18.2 许可证标注为 MIT（Copyright 2025 David J Wu 及/或其他作者），保留完整上游 LICENSE 文本与派生模板版权说明。
- 两个插件包加入 LICENSE 与 THIRD_PARTY_NOTICES.md。
- 七张历史界面截图因公开分发授权无法确认，移出公开发行资产；保留内部备份。
- 修正 INSTALL.md 的 packages/ 路径与 THIRD_PARTY_NOTICES.md 文件名引用。
- 旧 v0.7.0-rc.1 标签与提交保留；最终发布标签待确认。

### Host requirements

- 声明 `engines.dsh` / `dsh.engines.dsh`：`>=0.2.2-rc.5 <0.3.0`（根组合包、host、UI、bundle）。
- 当前验收宿主：DSH 0.2.2-rc.5。

### Verification

- Typecheck、474 项全量测试、58 项定向回归。
- 双插件构建、标准离线安装、真实 DSH 认证/加载/导航/KataGo 分析/取消/重分析。
- 独立源码归档与 Git bundle 恢复校验。

### Known limitations

- 真实 Chromium/DSH Web UI、真实 LLM、云端 F6 同形性能对照、耐久/Android PSS 未完成；见 `KNOWN-ISSUES.md`。
- 不包含 R8 OBSIDIAN UI；不包含 KataGo 二进制/模型/第三方资源。
- 不宣称性能提升百分比。


## [0.6.0] — 2026-12-09

### Added

- SGF/链接导入规则自动识别：中国（2002）、日本、韩国、Tromp-Taylor，明确 KM 优先。
- 韩国规则展示与 SGF 往返保留；底层映射日韩数目法。
- 让先识别：无 HA、KM[0]、黑先。
- 让子识别：HA>=2 + AB + PL，白先、让子数、让子石与告警。
- 工作台自定义贴目，规则切换联动与手动贴目保护。
- 规则自动识别、让先/让子、自定义贴目文档。

### Changed

- 让子局未写 KM 时默认贴目改为 **0**（原 0.5）。
- 导入棋谱不再无条件强制中国 7.5；按 RU/HA/AB/PL/KM 判定。
- 日韩数目法明确为「空地 + 提子 + 死子，不计公气」。

### Fixed

- 让子局 KM[0] 被改写为 7.5。
- review 棋谱规则大小写与 autosave 归属。
- PV 预览重叠、观战手数混入变化图。
- 全局问题手被 needsAllowMoves/scoreLoss fallback 污染。
- 报告 tier 被本地阈值重算降级。
## [0.4.0] — 2026-12-08

### Added

- `@gosoul/deploy`：KataGo Runtime Installer（平台检测 / Manifest / 下载校验 / 状态机 / 配置生成 / Analysis+GTP 自检 / 记录 / 注册表 / CLI）。
- 本机一键安装脚本 `scripts/install-katago-local.sh`。
- `docs/deploy/` 全套文档与 `THIRD_PARTY_NOTICES.md`；Manifest 模板。
- 真实设备（Android 内核 + proot Linux 容器）ARM64 CPU 端到端安装验证。

### Changed

- README 增加 Runtime Installer 章节；部署链路仍不自动下载未经验证的公网资源。

## [0.3.2] — 2026-12-08

### Added

- README 按「定位 → 预览 → 特性 → 快速开始 → 配置表 → 上游关系 → 许可证」重写。
- 快速开始明确前置条件：插件**不会**自动安装 KataGo / 模型 / analysis.cfg。
- 仓库更名为 `gosoul`，远程与元数据地址统一。

### Changed

- bundle 默认配置移除机器相关路径；KataGo 路径改由 profile 配置或独立服务配置提供。

## [0.3.1] — 2026-12-07

### Changed

- 插件昵称统一为「棋魂 GoSoul」；中英文简介改为产品介绍 + 使用方式 + 本地数据说明。
- 详情页预览重绘为分析工作台示意图（棋盘、棋手卡、胜率曲线、候选与变化列表），无文字、无外部资源。
- 独立服务/启动脚本等元数据同步 0.3.1。

## [0.3.0] — 2026-12-07

### Changed（破坏性重命名）

- 仓库与 npm 作用域整体改为 **GoSoul**：`@dsh-go/*` → `@gosoul/*`；目录 `packages/{go-core,katago-service,go-coach-bridge,go-board-ui,go-suite}` → `{core,engine,coach,board-ui,suite}`。
- DSH 插件改名：宿主 `dsh-go-katago` → **`dsh-gosoul`**；UI `dsh-go-katago-ui` → **`dsh-gosoul-ui`**；Loader 行 `go-katago-suite` → `gosoul-suite`。
- 独立服务/客户端/契约包统一到 `@gosoul/*`。

### Added

- 插件文档：`docs/plugin.md`、插件详情页 `plugin-host/locale/*.json` + `docs/DETAIL*.md` + 预览图。
- 插件图标：`plugin-host/icon.svg`（棋盘/棋子/魂光主题）。
- 根仓库元数据（repository/homepage）与 README CI 徽章。

本项目遵循语义化版本；契约另有 `CONTRACT_VERSION`。

## [0.2.0] — 2026-12-07

### Added

- MIT LICENSE；git 仓库与首个版本提交。

- `@gosoul/contracts`：BoardState / GameRecord / GameTree / AnalysisRequest / AnalysisResult / EngineStatus 的 v1 契约、JSON Schema 与版本握手。
- `@gosoul/game-service`：单所有者门面（Game + Engine + Live + RPC）。
- `@gosoul/service-server`：独立 HTTP/事件服务、Bearer token、`/health`、SIGTERM 优雅退出。
- `@gosoul/rpc-client`：浏览器/Node 通用 RPC 客户端。
- `plugin-host` / `plugin-ui`：宿主与 UI 拆分为两个包。
- `npm run mock:service`：无 KataGo 的 UI 开发服务。
- `docs/charter.md`、`governance.md`、`roadmap.md`、`adr/0001-0003`、`ui-api.md`。
- GitHub Actions CI、CONTRIBUTING、README。

### Changed

- DSH 插件改为通过 `GoGameService` 装配，工具/HTTP/standalone 共用一套状态。
- RPC 新增 `/api/gosoul/rpc`，保留旧 `/api/go-katago/rpc` 兼容。
- 运行 bundle 改为 host-only，不再加载前端。

### Fixed

- `provideService` 优先用 `ctx.effect` 注册清理，修复禁用插件时可能残留引擎的问题；`stop()` 幂等。
- 旧 UI 全屏遮罩/缺失样式导致的侧栏故障：UI 已拆出并暂时停用。

### Removed

- 宿主 bundle 中的 `dsh.client` 声明（UI 独立后不再需要）。
