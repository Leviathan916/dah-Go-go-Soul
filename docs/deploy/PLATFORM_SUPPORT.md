# 平台支持矩阵

| 平台 | 架构 | 后端 | 状态 | 证据 |
| --- | --- | --- | --- | --- |
| Linux 容器（Android 内核，proot） | arm64 | CPU | ✅ 实测 | 本机安装 + 分析 + GTP |
| Linux（原生发行版） | arm64 | CPU | ⚠️ 同 ABI，未独立验证 | — |
| Android 原生应用 | arm64 | CPU | ❌ 未实现 | 需 bionic 构建与 app exec |
| Linux | x64 | CPU | ⚠️ 设计支持 | 未验证 |
| Windows | x64 | CPU | ⚠️ 设计支持 | 未验证 |
| macOS | arm64/x64 | CPU | ⚠️ 设计支持 | 未验证 |
| 任意 | 任意 | CUDA/OpenCL | ⚠️ 仅检测 | 无驱动/二进制验证 |

说明：

- “设计支持”指 Manifest/平台检测/配置生成不排斥该平台，但**未在真机跑通**；
- 原生 Android 与 proot 容器的 ABI 不同（bionic vs glibc），不能混用二进制；
- 不通过伪造 `platform` 强行安装不兼容文件。
