# GoSoul v0.7.0-rc.1 升级说明

## 从 0.6.0 / 0.4.0 系列升级

1. 备份当前 DSH profile、棋谱库、配置与凭据；记录旧包版本。
2. 在独立 profile 中安装 `dsh-gosoul-0.7.0-rc.1.tgz` 与 `dsh-gosoul-ui-0.7.0-rc.1.tgz`，不要直接覆盖生产 profile。
3. 旧的 `@gosoul/*` 内部 workspace 版本统一为 `0.7.0-rc.1`；对外插件版本由 DSH manifest 显示为 `0.7.0-rc.1`。
4. 保留原 `cordis.patch.yml` 中的 KataGo executable/modelPath/configPath 与用户设置；仅核对插件配置键。
5. 如旧 profile 使用 0.6.0 包，请删除旧版安装记录后按标准 `dsh plugin add --offline` 安装新包；不要手工复制插件文件。
6. 启动独立实例验证：认证、棋谱加载、导航、真实 KataGo 分析、取消、取消后重分析。
7. 确认无异常后，再由需求所有者决定是否切换生产 profile。

## 数据与兼容

- 本版本不包含自动数据迁移；棋谱库格式未变，仍建议先备份。
- 本版本不包含 KataGo/模型；原有引擎路径与模型继续由用户提供。
- 本版本不包含 R8 OBSIDIAN UI；升级不会启用该 UI。
- 本版本没有性能优化承诺；历史性能对照仍未完成。

## 回退

- 停止新实例；恢复升级前 profile 目录与旧版本安装包。
- 不要删除原棋谱库；不要改动 `recovery/R6.4` 等历史冻结标签。
