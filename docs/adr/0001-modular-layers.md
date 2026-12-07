# ADR-0001: 四层模块与单所有者 GameService

- 状态：已接受
- 日期：2026-12-07

## 背景

原 `dsh-go-katago` 把宿主工具、引擎、RPC 与 Web 前端塞进同一个 bundle；UI 故障会拖累工具，且核心服务无法脱离 DSH 运行。

## 决策

1. 保持四层：基础设施（katago-service）、围棋核心（go-core）、应用（game-service/service-server/UI）、智能辅助（coach）。
2. `GoGameService` 是唯一拥有 `Game + KataGoEngine + LiveAnalysis` 的对象；DSH 工具、HTTP RPC、standalone 都通过它读写。
3. 两种宿主、一套装配：DSH 插件内嵌 GameService；standalone 用同一 GameService 提供独立进程。
4. 宿主包（plugin-host）不包含 `dsh.client`；UI 是独立包（plugin-ui）。

## 备选方案

- 继续单 bundle：实现快，但 UI/工具生命周期互相污染（已实际发生）。
- 强制 always-standalone：手机上多一个常驻进程、工具延迟增加；改为"默认内嵌、可选独立"。

## 影响

- 新增 `@gosoul/game-service`、`@gosoul/service-server`、`@gosoul/rpc-client`。
- 旧 RPC 路径保留 `/api/go-katago/rpc`，新增 `/api/gosoul/rpc`。
- 插件禁用必须清理引擎（见 ADR-0003 的生命周期修复）。
