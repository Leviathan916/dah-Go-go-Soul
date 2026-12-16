# GoSoul 契约 v1

代码：`@gosoul/contracts`（`packages/contracts`）。`CONTRACT_VERSION = 1`。

| 契约 | 说明 |
| --- | --- |
| `BoardState` | 当前棋盘快照（= `go-core` 的 `GameSnapshot`，不另造一份） |
| `GameRecord` | `info` + `sourceInfo` + `sgf` + `rootNodeId` |
| `GameTree` | 变化树视图（= `TreeNodeView`） |
| `AnalysisRequest` | `requestId` + `position(PositionSpec)` + 搜索参数 + lane |
| `AnalysisResult` | `requestId` + `gameRevision` + `analysisRevision` + `evaluation` + 引擎/模型标识 |
| `EngineStatus` | 六态 + PID/队列/版本/模型/日志 |

## 版本策略

- 字段**只增不删**；删除或改变语义必须提升 `CONTRACT_VERSION`，并写迁移说明。
- 启动握手：`assertContractVersion(value)`；不兼容直接报错，不做静默兼容。
- 每个跨进程消息应带 `schemaVersion: 1`；内部函数调用可省略，但序列化到边界时必须带。
- 所有分析结果必须可追溯：`requestId`、`gameRevision`、`analysisRevision`、`engineVersion/modelId`（未知则留空，禁止伪造）。

## 校验

```ts
import { ANALYSIS_REQUEST_SCHEMA, validateContract } from '@gosoul/contracts';
const r = validateContract(ANALYSIS_REQUEST_SCHEMA, value);
if (!r.ok) throw new Error(r.errors.join('\n'));
```

复用 `go-coach-bridge` 的轻量 schema 校验器，不引入额外依赖。
