# KataGo Runtime Installer 架构

## 分层

```
CLI / UI / future RPC
        │
DeployStateMachine + installKataGo()
        │
┌───────┼──────────────┬──────────────┬─────────────┐
Platform  Manifest     Download       Config        Records/Registry
Detector  Validator    + Checksum     Generator     (~/.gosoul)
        │
        └── 复用 @gosoul/engine（自检启动/分析）与节点 http/https
```

## 模块职责

| 模块 | 文件 | 职责 |
| --- | --- | --- |
| 平台检测 | `platform.ts` | OS/arch/ABI/Android 内核/容器形态/后端/内存/磁盘 |
| Manifest | `manifest.ts` | 校验、从本地文件生成、平台兼容性判断 |
| 下载 | `download.ts` | local/http(s)、Range 续传、重试、超时、缓存、SHA-256 |
| 校验 | `checksum.ts` | 文件大小 + SHA-256 |
| 状态机 | `state.ts` | 15 状态与合法转换 |
| 配置生成 | `config.ts` | analysis.cfg / gtp.cfg / engine-config.json（确定性） |
| 安装编排 | `installer.ts` | 检测→兼容→取资源→校验→安装→配置→自检→注册；失败清理 |
| GTP | `gtp.ts` | 真实子进程 GTP 握手（version/boardsize/clear_board） |
| 记录 | `records.ts` | installation / environment / verification / engine-config |
| 注册表 | `registry.ts` | `~/.gosoul/engines.json` 原子读写 |

## 状态机

`IDLE → DETECTING → CHECKING_COMPATIBILITY → RESOLVING_DEPENDENCIES → DOWNLOADING_ENGINE → DOWNLOADING_MODEL → VERIFYING → INSTALLING → CONFIGURING → STARTING → SELF_TESTING → READY`

失败：`→ ROLLING_BACK → FAILED`；取消：`CANCELLED`；非法跳转直接抛错。

## 安全约束

- 下载/复制后先校验大小与 SHA-256，再进入安装目录；
- staging 目录 + 原子 rename 提交，失败清理 staging；
- 不覆盖校验通过的已有安装（同 hash 直接复用）；
- 目标目录已有但校验失败时移到 `.broken-<ts>` 保留证据；
- 不自动下载/执行未经清单声明的文件；
- 不伪造平台、版本、哈希或测试结果。

## 与插件的关系

安装器只产出 `engine-config.json` 与 profile 片段；DSH 插件读取该配置启动 `@gosoul/engine`。
UI 通过 CLI 或未来 RPC 调用安装器，不直接写文件。
