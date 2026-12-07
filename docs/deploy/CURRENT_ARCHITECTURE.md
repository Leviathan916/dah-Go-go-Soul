# 现有架构审计（Phase 0）

审计对象：`gosoul` 仓库（原 `dsh-go-katago`，v0.4 前）。
审计方式：读取源码、测试、真实设备资产；不假定结构。

## 1. 已有模块

| 模块 | 现状 | 与部署系统的关系 |
| --- | --- | --- |
| `packages/core` | 棋盘、规则、SGF、GameTree、Game、EvalCache；无外部依赖 | 安装器不重复实现棋规 |
| `packages/engine` | KataGo Analysis Engine 进程管理、JSON-lines 协议、队列、取消、重启、健康检查 | **复用为运行时自检与后续 Runtime Manager 的基础** |
| `packages/suite` | GameService、实时分析、RPC/Web 路由 | 安装完成后通过 engine-config 接入 |
| `packages/coach` | Agent 工具与证据约束 | 不在部署链路内 |
| `packages/board-ui` | 棋盘/曲线（Claude 重做中） | 不在部署链路内 |
| `packages/dsh-adapter` | Cordis 生命周期薄适配 | 插件侧 |
| `plugin-host` / `plugin-ui` | DSH 宿主 / UI 壳 | UI 由 Claude 实现 |
| `packages/deploy`（新增） | 平台检测、Manifest、下载、校验、安装、配置、自检、注册 | 本子系统 |

## 2. 已有运行时能力（不重复实现）

`KataGoEngine` 已提供：

- 进程启动/停止/重启/健康检查、崩溃恢复；
- JSON-lines analysis 协议、请求队列、取消、超时、lane 顶替；
- 统一黑方视角、评估校验、旧结果 revision 防护。

因此安装器**不新建进程管理器**；自检与后续运行时直接复用 `@gosoul/engine`。

## 3. 现有资产（本机真实验证）

| 资产 | 路径 | SHA-256 | 说明 |
| --- | --- | --- | --- |
| KataGo 二进制 | `/root/katago/katago` | `a2d67a06…691b` | v1.18.2，Eigen(CPU)，容器内编译 |
| 模型 | `/sdcard/katago/g170-b6c96.bin.gz` | `f5d32604…d38d` | 3.8MB，日常 CPU 模型 |
| 分析配置 | `/root/katago/analysis.cfg` | — | 现有手写配置；安装器会生成新配置 |

## 4. 缺口（Phase 0 结论）

1. 没有 Manifest/资源注册表、下载器、校验器、安装状态机、安装记录；
2. 没有自动生成 analysis/gtp 配置的确定性模块；
3. 没有安装器 CLI 与注册表（引擎实例只存在于 profile 配置里）；
4. 没有可复现的安装报告（environment/verification records）；
5. 没有独立的下载源与官方 Android ARM64 资源清单（KataGo 官方主要发布 x64；本机是源码自编）；
6. 没有跨平台 CI / 原生 Android 验证。

## 5. 复用与新建边界

- **复用**：`@gosoul/engine`（进程与协议）、`@gosoul/core`（不涉及）、现有测试基础设施。
- **新建**：`@gosoul/deploy`（本子系统），只负责“把可执行资产安全地装好并验证”，不解释围棋规则、不承载 UI。
