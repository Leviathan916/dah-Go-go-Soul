# 实施缺口与待验证项

> 状态定义：**已实现且实测** / **已实现未验证** / **仅设计** / **未实现**。

| 能力 | 状态 | 说明 |
| --- | --- | --- |
| 平台检测（OS/arch/ABI/后端/磁盘） | 已实现且实测 | 本机：android 内核 + proot Linux 容器 + arm64 + CPU |
| 原生 Android（bionic）检测与安装 | 仅设计 | 需要 bionic 构建与 app 私有目录执行权限，未验证 |
| Engine/Model Manifest + 校验 | 已实现且实测 | 真实本地资产生成了 size/SHA-256 并通过 |
| 下载管理（HTTPS/Range/重试/超时） | 已实现未验证 | 代码与本地 HTTP 测试；未对真实外网源验证 |
| 本地资源源（local） | 已实现且实测 | 本机安装使用 |
| 缓存 / 离线安装 | 已实现且实测 | 测试覆盖源文件删除后离线安装 |
| 安装状态机 | 已实现且实测 | 非法跳转与正常链路有测试 |
| 配置生成 | 已实现且实测 | analysis.cfg / gtp.cfg / engine-config.json |
| Analysis 自检 | 已实现且实测 | 真实 KataGo 1.18.2，64 visits |
| GTP 握手 | 已实现且实测 | 真实 KataGo `version/boardsize/clear_board` |
| 安装记录 / 环境报告 / 校验报告 | 已实现且实测 | 写入安装目录 |
| 注册表（引擎实例） | 已实现且实测 | `~/.gosoul/engines.json` |
| 重复安装复用 | 已实现且实测 | 同 hash 直接复用 |
| 失败回滚/暂存清理 | 已实现且实测 | 校验失败测试 |
| 更新/多版本并存 | 部分 | 目录按版本+模型隔离；无自动更新策略 |
| 卸载 | 已实现且实测（CLI） | 删除实例目录 + 注册表 |
| Windows / macOS / Linux x64 | 仅设计 | Manifest/平台字段支持，未在真机验证 |
| CUDA / OpenCL 后端 | 仅检测 | 无可用驱动/二进制，未验证 |
| 下载源签名/来源验证 | 部分 | HTTPS + SHA-256；未做 GPG/cosign |
| UI“安装引擎”按钮 | 未实现 | 需 Claude 在 UI 调用 CLI/RPC |
| 官方 arm64 预编译清单 | 未实现 | 需维护者按许可证与实测结果录入，不编造 |
