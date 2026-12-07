# KataGo Runtime Installer — 工程实施报告

- 日期：2026-12-08
- 执行模型：DeepSeek
- 许可证：自研部分 MIT；KataGo 等第三方遵循各自许可证
- 结论：**框架可运行，Android（proot Linux 容器）ARM64 CPU 端到端已实测通过**；原生 Android、公网下载源、GPU 后端与跨平台真机仍未验证

## 1. 实际修改/新增文件

| 文件/目录 | 说明 |
| --- | --- |
| `packages/deploy/src/types.ts` | 平台/Manifest/状态/记录类型 |
| `packages/deploy/src/platform.ts` | OS/arch/ABI/Android 内核/容器/后端/内存/磁盘检测 |
| `packages/deploy/src/manifest.ts` | Manifest 校验、从真实文件生成、兼容性判断 |
| `packages/deploy/src/checksum.ts` | 文件大小 + SHA-256 |
| `packages/deploy/src/download.ts` | local/http(s)、Range 续传、重试、超时、缓存、校验 |
| `packages/deploy/src/state.ts` | 15 状态机与合法转换 |
| `packages/deploy/src/config.ts` | analysis.cfg / gtp.cfg / engine-config.json 确定性生成 |
| `packages/deploy/src/installer.ts` | 安装编排、staging、自检、失败清理、注册 |
| `packages/deploy/src/gtp.ts` | 真实 GTP 子进程握手 |
| `packages/deploy/src/records.ts` | 安装/环境/校验报告与 engine-config |
| `packages/deploy/src/registry.ts` | `~/.gosoul/engines.json` |
| `packages/deploy/src/cli.ts` | `detect / manifest-* / install / status / verify / selftest / list / uninstall / profile-config` |
| `packages/deploy/templates/gtp.cfg` | 基于 KataGo 官方 gtp_example.cfg（MPL-2.0） |
| `packages/deploy/test/deploy.test.ts` | 9 条部署测试 |
| `manifests/` | Manifest 规范与不可直接使用的模板 |
| `scripts/install-katago-local.sh` | 本机一键安装（local 资源） |
| `docs/deploy/*.md` | 架构、安装、平台、可复现、排障、审计、缺口、本报告 |
| `THIRD_PARTY_NOTICES.md` | 第三方许可证与来源说明 |

## 2. 实际测试结果（已运行）

### 2.1 单元/集成测试

`npm test` 共 **216** 项全部通过（含 deploy 9 条）。deploy 覆盖：

- 平台检测（Android 内核 / proot 容器 / bionic 区分）；
- Manifest 占位符/坏哈希/未知兼容性拒绝；
- 配置确定性；
- 状态机非法跳转拒绝；
- mock 引擎端到端安装 + 记录 + 注册 + 重复安装复用；
- 校验失败清理 staging、不改注册表；
- 源文件删除后的离线缓存安装；
- 本地 HTTP 下载 + SHA-256；
- 真实子进程 GTP 握手（mock GTP）。

### 2.2 真实设备（Android 内核 / proot Ubuntu / ARM64）

环境检测：

```
os=linux arch=arm64 runtime=linux-container androidKernel=true abi=gnu backend=cpu
cpuCount=8 freeDiskMB≈226156 kernel=5.15.180-android13
```

安装输入（真实文件生成 Manifest）：

- KataGo v1.18.2 Eigen(CPU)：`a2d67a0625cb360d264470357fcb1c61c215d67b81babfd264ea9b208719691b`，8,215,352 bytes
- g170-b6c96：`f5d32604e3675c480c7c8f6aa579a1ea857135628a0afccc8fa56330fbacd38d`，3,827,339 bytes

安装结果（实测）：

- 目录：`/root/.gosoul/runtime/katago-1.18.2-cpu-g170-b6c96`
- 状态：READY；重复安装复用
- 自检：Analysis Engine 启动成功；64 visits 返回候选；GTP `version / boardsize 19 / clear_board` 通过
- GTP 版本串：`1.18.2+g170-b6c96-s175M`
- 安装耗时（缓存已命中）：约 1.6s
- 记录：installation/environment/verification/engine-config 全部落盘
- 注册表：`~/.gosoul/engines.json`

## 3. 状态矩阵

| 项 | 状态 |
| --- | --- |
| 框架与 CLI | **已实现且实测** |
| Android（proot 容器）ARM64 CPU 端到端 | **已实现且实测** |
| 本地资源 / 缓存 / 离线 | **已实现且实测** |
| 分析自检 + GTP 握手 | **已实现且实测** |
| 失败清理 / 重复安装复用 | **已实现且实测** |
| 公网下载（真实 URL） | 已实现未验证（不编造源） |
| 原生 Android（bionic） | 未实现 |
| Windows/macOS/Linux x64 | 仅设计 |
| CUDA/OpenCL | 仅检测 |
| UI“安装引擎”按钮 | 未实现（需 UI 侧调用） |
| 自动更新/多版本切换 | 部分（目录隔离，无更新策略） |

## 4. 已知问题与限制

1. **无公开、已验证的 Android/ARM64 下载清单**：KataGo 官方主要发布 x64；本机为源码构建。安装器优先 local 资源，公网 Manifest 需维护者按实测录入。
2. **proot ≠ 原生 Android**：当前二进制为 glibc/Linux ABI，在 Android 内核的 Ubuntu 容器中运行；原生 App 进程需 bionic 构建与 app 私有目录执行权限。
3. **GTP 配置必须完整**：KataGo GTP 有大量必填键，因此基于官方模板生成；analysis 配置为精简版。
4. **更新机制**：按版本/模型目录隔离，暂无一键升级/回滚到上一版本；失败不会覆盖成功实例。
5. **UI 集成**：安装器目前通过 CLI 调用；Claude 的 UI 需要调用 CLI 或后续 RPC。
6. **下载安全**：仅 SHA-256 + HTTPS，未做签名/来源证明；不执行校验前的文件。
7. **DSH 集成状态**：当前设备的 profile 仍指向旧 `/root/katago` 资产；安装器已产出可直接粘贴的配置片段，但尚未切换为默认引擎（需重启 DSH 验证）。

## 5. 后续路线图

1. 为各平台录入**经真实设备验证**的 Manifest（URL、SHA-256、许可证、兼容性）。
2. 完成原生 Android（bionic）构建与 app 私有目录执行验证。
3. 加安装器 RPC（供 UI 一键按钮）与进度事件。
4. 增加更新/回滚/多版本切换与驱动后端验证（CUDA/OpenCL）。
5. 跨平台 CI（Windows/macOS/Linux x64）与安装矩阵测试。
6. 公网下载的镜像、限速、断点续传真实验证。
