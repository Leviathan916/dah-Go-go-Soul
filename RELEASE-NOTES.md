# GoSoul v0.7.0-rc.1 — Foundation

发布日期：2026-12-16（预发布候选，非生产稳定版）
基线：`5e03158f653ef1aca0ec8d1e88fc0269ffabdb01`（`r7-g2.6-rc`）
版本：`0.7.0-rc.1`
代号：**Foundation**

## 本版本内容

- 版本元数据统一为 `0.7.0-rc.1`：根 package、内部 workspace、插件 manifest、锁文件根/工作区版本、部署安装器版本号与安装文档。
- 基于已验收的 R6.4 恢复源码与 R7-G2.5/G2.5a/G2.6 修复：
  - `cancelAll` RPC dispatch、取消语义、Live 生命周期、复盘重复取消与 count 口径修复。
  - 已有的跨局一致性修复（旧导航响应、棋谱打开乱序、滑块延迟任务）保留并通过回归。
  - 自动分析 UI/宿主一致性与多客户端状态同步通过测试。
  - 可靠导航、回执/ACK/退役、Peer 生命周期与标准离线安装保留。
- 发布文档：RELEASE-NOTES、CHANGELOG、INSTALL、UPGRADE、KNOWN-ISSUES、DISCLAIMER、THIRD_PARTY_NOTICES.md、LICENSE。

## 公开分发合规校正

- KataGo 上游 v1.18.2 的 `LICENSE` 核对为 **MIT**（Copyright 2025 David J Wu 及/或其他作者）；修正此前 MPL-2.0 错误标注，并在 `third_party/KataGo-1.18.2-LICENSE.txt`、`packages/deploy/templates/KataGo-1.18.2-LICENSE.txt` 与 `THIRD_PARTY_NOTICES.md` 保留完整上游许可文本。
- 派生的 `packages/deploy/templates/gtp.cfg` 文件头保留上游版权、版本与完整许可文本位置。
- 两个独立插件包均包含项目 `LICENSE` 与 `THIRD_PARTY_NOTICES.md`。
- 七张历史界面截图未发现可核实的公开分发授权（含棋谱与背景素材），不纳入公开发行资产；原始文件保留内部备份，公开源码/包/Release.zip 均不含截图。
- `INSTALL.md` 的离线安装命令已对齐 Release.zip 的 `packages/` 目录结构。
- `THIRD_PARTY_NOTICES.md` 文件名引用已统一。
- 未移动原 `v0.7.0-rc.1` 本地冻结标签；最终发布标签归属待需求所有者确认。

## 宿主要求

- 根组合包、`dsh-gosoul`、`dsh-gosoul-ui` 与 `plugin-bundle` 均声明 `engines.dsh` 与 `dsh.engines.dsh`：`>=0.2.2-rc.5 <0.3.0`。
- 当前已验收宿主为 DeepSeek Harness `0.2.2-rc.5`；低于该版本或 `0.3.0` 及以上将被宿主安装/启动兼容性检查拒绝，需另行验证。

## 验证摘要

- Typecheck、474 项全量测试、58 项定向回归通过（主开发环境）。
- 双插件构建、标准离线安装、真实 DSH 认证/棋谱加载/导航/KataGo 分析/取消/重新分析通过。
- 独立源码归档与 Git bundle 恢复，355 项基础清单通过。
- 详细证据见内部验收记录，不在公开发布包中附带原始测试日志。

## 不包含

- R8 OBSIDIAN 新 UI。
- KataGo 二进制、模型权重、MakaGO 题库或其他第三方资源。
- D/P4/S/M1 性能优化路线。
- 未验证的优化收益承诺。

## 发布边界

- 预发布候选；未完成真实 Chromium UI、真实 LLM、云端 F6 性能对照、30 分钟耐久/Android PSS 等验收。
- 具体限制见 `KNOWN-ISSUES.md` 与 `DISCLAIMER.md`。
- 未自动合并 main、未创建公开 Release、未发布 npm 包。
