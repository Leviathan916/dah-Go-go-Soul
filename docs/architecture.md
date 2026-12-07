# GoSoul 架构（v0.2）

## 四层与单所有者

```
UI (dsh-go-katago-ui / 未来桌面端)
        │  HTTP RPC v1（/api/gosoul/rpc + 事件流）
        ▼
GameService（@gosoul/game-service）—— 唯一持有 Game + KataGoEngine + LiveAnalysis
        │
        ├─ go-core（规则/棋谱/树/评估缓存）
        ├─ katago-service（进程/协议/队列）
        └─ go-coach-bridge（工具接口，调用 GameService）
        ▲
        │
DSH 宿主插件（dsh-go-katago）：注册工具 + 在 DSH webServer 挂路由
standalone（@gosoul/service-server）：同一 GameService 的独立进程 + token
```

- **单所有者**：同一时刻只有 GameService 能改 `Game`；UI 与 HTTP 客户端只读快照/发命令。
- **两种宿主、一套装配**：DSH 插件内嵌 GameService；standalone 使用同一 `GoGameService`。
- **UI 与宿主分属两个包**：宿主包没有 `dsh.client`；UI 包没有引擎代码。任一可独立启停。
- **契约**：跨边界数据定义在 `@gosoul/contracts`，v1 只增不删。

## 目录

| 目录 | 职责 |
| --- | --- |
| `packages/contracts` | v1 契约 TS 类型 + JSON Schema + 版本握手 |
| `packages/go-core` | 棋盘、规则、SGF、GameTree、Game、EvalCache |
| `packages/katago-service` | KataGo 进程与协议、队列、取消、重启 |
| `packages/game-service` | 单所有者门面：Game + Engine + Live + RPC host |
| `packages/service-server` | 独立 HTTP/事件服务（token、健康检查、SIGTERM） |
| `packages/rpc-client` | 浏览器/Node 通用 RPC 客户端 |
| `packages/go-coach-bridge` | Agent 工具与证据约束 |
| `packages/go-board-ui` | 棋盘/曲线/工作台（Claude 可重构） |
| `packages/dsh-adapter` | Cordis 生命周期薄适配 |
| `plugin-host` | DSH 宿主 bundle（无 client） |
| `plugin-ui` | DSH UI bundle（当前空壳，Claude 实现） |

## 数据流

1. UI/客户端 `POST /api/gosoul/rpc {requestId, type, payload}`。
2. 宿主 `GoRpcHost` 校验后调用 GameService/棋局/引擎。
3. 结果与事件（`snapshot`/`engineStatus`/`evaluation`/`reviewProgress`）经 `GET ?since=<seq>` 长轮询回传。
4. 所有分析结果带 `requestId + gameRevision + analysisRevision`；旧结果不能覆盖新局面。

## 与 DSH 的关系

宿主插件通过 `ctx.effect` 注册清理：插件禁用时取消分析、关闭 RPC、停止引擎。
UI 插件不参与宿主生命周期；它被禁用时工具与引擎照常工作。
