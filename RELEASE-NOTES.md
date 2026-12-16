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
- 发布文档：RELEASE-NOTES、CHANGELOG、INSTALL、UPGRADE、KNOWN-ISSUES、DISCLAIMER、THIRD-PARTY-NOTICES、LICENSE。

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
