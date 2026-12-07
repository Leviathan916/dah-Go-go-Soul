# 可复现性规范

## 版本锁定

- Engine/Model Manifest 固定 `version`、`filename`、`size`、`sha256`；
- 安装目录名包含 engine 版本 / 后端 / model id；
- 安装记录保存完整 Manifest（含来源、许可证、provenance）。

## 校验

- 缓存命中、下载完成、安装完成后都对文件做大小 + SHA-256 校验；
- 配置文件的哈希也写入 `installation-manifest.json`；
- `verify` 命令可随时复核。

## 配置确定性

`generateConfigs()` 是纯函数：相同输入 → 相同 `analysis.cfg` / `gtp.cfg` / `engine-config.json`。
GTP 配置基于 KataGo 官方 `gtp_example.cfg` 模板（MPL-2.0），只覆盖必要键。

## 安装记录

每个安装目录包含：

- `installation-manifest.json`：平台、Manifest、文件哈希、配置；
- `environment-report.json`：检测时的 OS/arch/ABI/后端/内存/磁盘/CPU；
- `verification-report.json`：自检结果（分析 + GTP + 时长）；
- `engine-config.json`：可直接给插件/服务消费；
- `install.log`：状态与错误。

## 测试

```bash
npm test          # 含 deploy 单元/集成测试
```

覆盖：平台检测、Manifest 占位符拒绝、确定性配置、状态机非法跳转、
mock 引擎端到端、重复安装复用、校验失败回滚、离线缓存、GTP 握手。

## 真实设备记录

见 [REPORT.md](REPORT.md)：引擎/模型哈希、安装耗时、自检输出均来自实际运行。
