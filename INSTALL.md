# GoSoul v0.7.0-rc.1 安装说明

## 适用版本

- 产品版本：`0.7.0-rc.1`（Foundation，预发布候选）
- 插件包：`dsh-gosoul-0.7.0-rc.1.tgz`、`dsh-gosoul-ui-0.7.0-rc.1.tgz`
- 运行环境：DeepSeek Harness（已验证 0.2.2-rc.5；其他版本需单独验证）
- Node.js：建议 22 或 24；构建/测试使用 22.23.2，F6 使用 24.22.3
- KataGo：**不随包分发**；需要用户自行提供可执行文件与模型，并确认其许可证

## 安装前

1. 备份棋谱库、插件 profile、配置与凭据。
2. 在独立测试 profile 或独立 DSH 实例中安装，不要直接覆盖生产 profile。
3. 核对 `SHA256SUMS.txt` 与 `SOURCE-MANIFEST.sha256`。
4. 确认 DSH 标准插件管理器与 `pnpm` 可用；离线安装不下载依赖。

## 安装

```bash
# 使用独立 profile 名称；不要直接安装到正在使用的生产 profile
unzip GoSoul-v0.7.0-rc.1-Release.zip
cd GoSoul-v0.7.0-rc.1
dsh --profile gosoul-rc --from-default-profile web --dump-config
dsh plugin --profile gosoul-rc add --offline ./packages/dsh-gosoul-0.7.0-rc.1.tgz
dsh plugin --profile gosoul-rc add --offline ./packages/dsh-gosoul-ui-0.7.0-rc.1.tgz
```

安装后在 profile 的 `cordis.patch.yml` 配置 KataGo 路径、模型、分析配置；示例：

```yaml
- id: gosoul-suite
  config:
    katago:
      executable: /path/to/katago
      modelPath: /path/to/model.bin.gz
      configPath: /path/to/analysis.cfg
      reportAs: BLACK
      defaultMaxVisits: 200
    autoAnalyze: true
    komi: 7.5
```

然后启动独立实例并核对：

```bash
dsh --profile gosoul-rc --dump-config
# 启动命令按本机 DSH 版本使用；不要占用生产端口
# 通过 DSH URL 中的 token 登录后检查：
# - 插件 manifest 版本为 0.7.0-rc.1
# - 打开棋谱、导航、真实 KataGo 分析、取消与重新分析
```

## 包内不含

- KataGo 可执行文件、模型权重、第三方题库。
- 用户棋谱、私人配置、认证凭据、测试 token、绝对路径、内部日志。
- 测试证据或内部验收归档。

## 验证与回退

- 安装后确认两插件版本均为 `0.7.0-rc.1`，并运行基本加载/导航/分析/取消冒烟。
- 如异常，停止该独立实例并恢复旧 profile；不要在生产 profile 直接覆盖。
- 旧版本包/配置备份应保留，具体见 `UPGRADE.md`。
