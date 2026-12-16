# Evaluator → Claude 复盘 UI 对接契约

- 原则：**UI 只消费 `EvaluationReport`（经 `buildReviewReportPayload(report)` 包装），严禁在 `plugin-ui` 中重复实现损目、六档分类、吻合度或棋力算法。**
- 浏览器打包约束：`plugin-ui` 只能从 `@gosoul/evaluator`（纯前端主包）导入类型或 `buildReviewReportPayload`；**严禁**导入 `@gosoul/evaluator/node`。

## 1. 棋力展示强约束

```ts
import type { ReviewUiReportPayload } from '@gosoul/evaluator';

// 渲染棋力卡片时必须直接展示 badge（未校准时固定为 "实验/未校准"）
function renderStrengthBadge(payload: ReviewUiReportPayload, color: 'black' | 'white') {
  const s = payload.strengthDisplay[color];
  return `${s.rankRange}（${s.badge}）`; // 例如："业余 5段 – 6段（实验/未校准）" 或 "样本量不足（实验/未校准）"
}
```

## 2. 阶段切片与问题手折叠

- `report.byPhase[phase]` 直接提供 `'all' | 'opening' | 'middlegame' | 'endgame' | 'custom'` 五个切片的 `black` / `white` 指标与 `blunders`。
- 默认开启“不指出重复恶手”时，UI 只需过滤 `blunders.filter(b => !b.suppressed)`；切回展示全部时无需重算。

## 3. Human SL 功能入口开关

- 在宿主侧配置真实 Human SL 权重（`.bin.gz`）并通过 `createNodeHumanSlManager` 验证前，**UI 不得暴露 Human SL 风格诊断入口**。
