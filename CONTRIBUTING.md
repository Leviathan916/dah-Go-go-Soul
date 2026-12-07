# 贡献指南

## 分支与提交

- 一个 PR 只做一件事；接口变更单独 PR。
- 提交信息说明「为什么」而不只是「改了什么」。

## 必须通过的检查

```bash
npm run typecheck
npm test
npm run build:bundles
```

真实引擎相关改动另需跑：

```bash
node --import tsx scripts/smoke-katago.ts
```

## 接口变更

- 跨模块/跨进程契约在 `packages/contracts`，字段只增不删。
- 删除或改义必须提升 `CONTRACT_VERSION` 并附迁移说明。
- 修改 `go-core` / `katago-service` 公共接口，需要说明影响范围、兼容方案与新增测试。

## 高风险区域

黑白颜色映射、坐标转换、ownership 符号、规则/贴目映射、SGF 顺序、劫争/提子、分析版本对应关系。修改这些必须补边界测试。

## UI 贡献

UI 只通过 `docs/ui-api.md` 访问宿主；不得在 UI 内实现棋规，不得注册全屏遮罩或覆盖宿主全局样式。UI 与宿主是两个包，UI 被禁用后工具必须照常工作。
