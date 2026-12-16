# ADR-0002: 冻结契约 v1

- 状态：已接受
- 日期：2026-12-07

## 决策

- 在 `@gosoul/contracts` 固定 6 个跨边界契约：BoardState、GameRecord、GameTree、AnalysisRequest、AnalysisResult、EngineStatus。
- `CONTRACT_VERSION = 1`，字段只增不删；删除/改义必须升版本并附迁移说明。
- `BoardState` 直接复用 `GameSnapshot`，`GameTree` 复用 `TreeNodeView`，不另造平行模型。
- 分析结果必须带 `requestId / gameRevision / analysisRevision`；引擎/模型未知时留空，禁止伪造。

## 影响

- UI 与 standalone 客户端只依赖契约，不依赖 Node 对象。
- 新增字段默认可选，避免小改动就破坏兼容。
- 后续 M4/M5 的新模型（棋谱库、教练）先评估是否进入 v1，不提前锁死实现。
