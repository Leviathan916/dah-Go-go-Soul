# ADR-0003: UI 与宿主隔离

- 状态：已接受
- 日期：2026-12-07

## 背景

一次 UI 改版中，侧栏入口缺少样式表导致 SVG 撑满，面板用全屏遮罩且关闭路径失效，用户无法进入侧栏。根因不是插件冲突，而是 UI 与宿主同包、UI 拥有全屏遮罩。

## 决策

1. UI 独立为 `plugin-ui`（`dsh-go-katago-ui`），宿主 `plugin-host` 不含 `dsh.client`。
2. UI 只通过 `/api/gosoul/rpc` 访问宿主；禁用 UI 不得影响工具与引擎。
3. UI 规范（评审强制）：默认不用全屏遮罩；必须用遮罩时提供 Esc/点遮罩/显式关闭三条路径；入口用紧凑控件；CSS 只用自有前缀；不覆盖宿主全局 `[data-slot]`。
4. 宿主生命周期清理改用 `ctx.effect`，`stop()` 幂等，禁止留下孤儿引擎。

## 影响

- UI 可独立启停与替换（Claude）。
- 运行 profile 先只装 host-only，确认侧栏稳定后再装 UI。
- 后续 UI 代码评审必须对照 `docs/ui-api.md` 的约束。
