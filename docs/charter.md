# 棋魂（GoSoul）项目章程 v1.0（摘要与执行口径）

> 项目归属：DeepSeekHorseshoes 生态 · 状态：规划与基础建设阶段 · 核心引擎：KataGo
> 本文是章程摘要与工程执行口径；完整原文以用户提供的 v1.0 文档为准，重大修改需保留版本记录与理由。

## 愿景

降低专业围棋 AI 的使用门槛，让普通棋友也能拥有自己的围棋研究工具。
**普世惠民，群星共济。**

棋魂不是"把 KataGo 包装成聊天工具"，而是一套可独立运行、可扩展的围棋 AI 基础设施与研究工作台。

## 核心原则

1. **核心业务与宿主解耦**：引擎/棋局服务不得依赖 DSH 的私有 UI 或内部业务 API 才能启动。
2. **棋规单一来源**：棋盘、合法性、提子、劫争、贴目、SGF 只由 `go-core` 负责；UI、适配层、教练模块不得各写一套。
3. **明确数据契约**：跨模块/跨进程使用 `@gosoul/contracts`（v1）；字段只增不删。
4. **分析可追溯**：结果必须带 `requestId / gameRevision / analysisRevision / 引擎与模型标识`，旧结果不得覆盖新局面。
5. **证据约束**：AI 教练只解释引擎结果，不伪造胜率、目差或变化；证据不足必须说明不确定性。
6. **可独立测试**：每个核心模块都能脱离 DSH 单测；真实 KataGo 验证不能由 mock 代替。
7. **开放**：核心代码、部署方法、配置模板、性能数据、排障方法、接口规范、贡献文档尽可能公开。

## 四层架构

| 层 | 组件 |
| --- | --- |
| 基础设施 | KataGo Runtime、Process Manager、Hardware Adapter、Model Manager、Scheduler、Protocol Adapter |
| 围棋核心 | go-core、Board State、Rule Engine、SGF Parser/Serializer、Game Tree、Analysis Schema |
| 应用与交互 | Review / Research / Study Workbench、Game Library、Engine Console、Import/Export |
| 智能辅助 | Go Coach、Critical Move Detector、Mistake Analyzer、Variation Explainer、Training Planner、Style Analyzer |

## 模块职责

| 模块 | 职责 |
| --- | --- |
| `go-core` | 棋盘、规则、棋局状态、SGF、变化树；不依赖 DSH/前端框架 |
| `katago-service` | 引擎进程、协议、队列、取消、超时、异常恢复；真实进程验证 |
| `game-service` | 单所有者门面：Game + Engine + Live + RPC（DSH 与 standalone 共用） |
| `service-server` | 独立 HTTP/事件服务、token、健康检查、优雅退出 |
| `go-coach-bridge` | Agent 工具接口、分析数据转换、证据约束 |
| `go-board-ui` | 棋盘与棋谱交互；不实现棋规 |
| `dsh-adapter` | DSH 插件注册、宿主生命周期薄适配 |
| `go-record-importer` | 外部平台棋谱适配（M4，尚未实现） |

## 里程碑（摘要）

| 里程碑 | 目标 | 状态 |
| --- | --- | --- |
| M0 | 架构冻结与工程基线（结构、契约、接口、规范、风险） | 基本完成（待 LICENSE/git） |
| M1 | KataGo 引擎接入（启动/分析/取消/恢复/日志） | 已完成（真实 1.18.2） |
| M2 | 围棋核心服务（棋盘/棋规/SGF/树/分析模型） | 大部分完成（规则映射限 3 组） |
| M3 | 围棋工作台（复盘/研究/打谱/引擎控制/移动端） | 宿主 API 就绪；UI 由 Claude 重做 |
| M4 | 棋谱生态（棋谱库/SGF/外部链接/野狐适配） | 未开始 |
| M5 | AI 教练（关键手/失误/变化/棋风/训练建议） | 基础工具已可用，解释层待增强 |
| M6 | 开源发布（安装/配置/FAQ/性能/贡献指南/演示） | 文档与 CI 起步；待补安装与截图 |

## 协作分工（推荐，不是永久限制）

- **DeepSeek**：现有插件业务、工具与插件能力、核心服务、重构与测试、DSH 集成。
- **Claude**：UI 架构、交互、视觉、响应式、工作台页面；不得擅自修改 go-core/katago-service 契约。
- **ChatGPT**：架构/契约/协议/棋规审查、代码审查、测试方案、集成验收、风险分析。
- **KataGo**：局面评估、候选、胜率/目差、变化搜索；不负责 UI/棋谱管理/自然语言。

任何模型都可以提跨模块改进，但必须走统一接口、测试与审查流程。项目以工程正确性为准，不以某个模型的输出为准。
