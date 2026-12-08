# Natural Go Language Layer（围棋自然语言表达层）补丁报告

## 1. Phase 0 现有讲解链路审计

- **现有讲解文本入口**：`packages/commentary/src/generator.ts`（`buildCommentaryTask`、`buildLlmCommentaryPrompt`）与 `packages/commentary/src/strategic.ts`（`analyzeStrategicContext`）。
- **暴露问题**：原版把 `visits`、`local 归属变化 -0.101`、`同一落子前根局面的候选中` 等内部工程字段与免责自检直接写进正文，且白棋落子仍报“黑胜率”，导致 LLM 与兜底文本读起来像引擎日志。
- **最小侵入策略**：不修改 `packages/core`、`engine`、`evaluator`、`coach` 既有工具签名与 UI 现有布局，只在 `packages/commentary/src/language/` 新增独立表达层并更新 `generator.ts`、`strategic.ts`。

## 2. 新增与修改文件清单

| 文件 | 职责 |
| :--- | :--- |
| `packages/commentary/src/language/intent.ts` | 讲解意图识别（8 种场景/追问意图，不套用单一模板） |
| `packages/commentary/src/language/semantics.ts` | 棋理语义组织（行棋方视角胜率、盘面语境、数据角标分离） |
| `packages/commentary/src/language/depth.ts` | 三档讲解深度（入门 / 业余段位 / 高水平棋理，共享同一事实） |
| `packages/commentary/src/language/style-guard.ts` | 表达质量校验（拦截“从数据可以看出”等机械腔、visits/ownership 泄露，最多重试 1 次） |
| `packages/commentary/src/language/natural-generator.ts` | 自然语言 LLM Prompt 构造与人类口吻兜底渲染器 |
| `packages/commentary/src/language/index.ts` | 统一导出表达层接口 |
| `packages/commentary/src/board-context.ts` | 纯规则盘面区域、线位与周边棋子语境提取 |
| `packages/commentary/src/strategic.ts` & `generator.ts` | 接入行棋方视角与自然语言模板 |
| `packages/commentary/test/natural-language.test.ts` | 意图、深度、机械腔拦截与证据不足兜底测试 |

## 3. 新旧表达对照（第 30 手 白 G4）

- **补丁前**：「落子前评估为黑胜率 58.3%、目差 4.1 (202 visits)... local 归属变化为 -0.101... 这些只是 ownership 数值变化，不等于“实地/外势”或“厚薄”结论。」
- **补丁后**：正文只保留棋理人话（「白方实战下在左下四线 G4（靠近己方棋子）；而更值得优先考虑的是右上三线 R17（空旷大场附近）。实战略微偏缓，大致亏了约 1.6 目……」），`202 visits`、胜率与置信度统一收入底部 `metricsFooter`。

## 4. 已知限制与后续建议

- 棋理深层归因（如区分“愚形”与“大场缓手”）仍受限于 KataGo 是否提供 `ownership` 与足够 `visits`；证据不足时本层会主动降级说明，不强行编造理由。
- 若要在 UI 上增加「入门 / 业余段位 / 高水平」切换下拉框，只需在 `commentaryExplainMove` / `commentaryFollowUp` 请求参数透传 `depth?: CommentaryDepth` 即可。
