# Changelog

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
