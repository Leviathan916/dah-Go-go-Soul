# GoSoul v0.7.0-rc.1 版本差异

- 基点：`5e03158f653ef1aca0ec8d1e88fc0269ffabdb01`（`r7-g2.6-rc`，355 项清单通过）
- 发布准备分支：`release/v0.7.0-rc.1`
- 版本：`0.7.0-rc.1`（Foundation）
- 仅版本元数据与发布文档变更；未升级依赖、未改业务逻辑、未新增优化。

## 版本元数据

- 根 `package.json`：`0.6.0` → `0.7.0-rc.1`。
- `plugin-host`、`plugin-ui`、`plugin-bundle`：`0.6.0` → `0.7.0-rc.1`。
- `packages/*` 内部 workspace：`0.4.0` / `0.1.0` → `0.7.0-rc.1`（统一版本）。
- `package-lock.json` 根与 workspace 条目版本同步为 `0.7.0-rc.1`；未修改第三方依赖版本。
- `packages/deploy/src/installer.ts` 的 `INSTALLER_VERSION`：`0.4.0` → `0.7.0-rc.1`。
- `README.md` 版本示例与说明更新为 `0.7.0-rc.1`；历史 `docs/release-0.6.0.md`、`docs/phase5-acceptance.md` 保留原样。
- 未发现 UI 源码硬编码产品版本；UI 的“版本”字段显示引擎/部署状态版本，不回改业务逻辑。

## 发布文档

新增/更新：`RELEASE-NOTES.md`、`CHANGELOG.md`、`INSTALL.md`、`UPGRADE.md`、`KNOWN-ISSUES.md`、`DISCLAIMER.md`、`THIRD-PARTY-NOTICES.md`、`LICENSE`、`VERSION-DIFF.md`。

## 不变更

- 依赖版本、锁文件解析结果（仅版本元数据）、业务源码、测试阈值、历史冻结标签、main。
- 不包含 KataGo/模型、用户棋谱、凭据、测试日志或内部证据。
