# GoSoul v0.7.0-rc.1 已知问题与未验证项

本版本为预发布候选；以下不视为已通过。

## 未验证

- 真实 Chromium / 真实 DSH Web UI 的渲染、点击、取消按钮、自动分析 UI；此前仅记录 NOT_TRIGGERED。
- 真实 LLM 讲解（BLOCKED）。
- 云端 F6 上原始基线与候选的完整同形性能对照；G2.4 已冻结。
- 30 分钟连续运行、Android App PSS、真机触控。
- 完整生产 profile 上的多客户端 UI 行为。

## 已知时序问题

- `packages/dsh-adapter/test/transport-poll.test.ts` 的严格 `<160 ms` 断言在独立恢复副本中出现过一次 `204 ms` 失败（473/474）；主开发环境 474/474。阈值未改，失败记录保留。
- 小样本性能数据噪声较大；本轮发布不宣传任何性能提升百分比。

## 功能/接口限制

- `cancelAll` 的 `cancelled` 为 analyze controllers、live 分析与 reviewReport 的并集；`count` 只统计 controllers。reviewReport 不计 count、live 不计 count。
- 自动分析 UI 已有修复通过 React/jsdom 测试；真实浏览器页面未本轮重跑。
- 未分发 KataGo 二进制/模型；用户需自行提供并遵守许可证。
- R8 OBSIDIAN 新 UI 不在本版本。

## 公开分发资产限制

- 七张历史界面截图（01–07）未发现可核实的棋谱、背景及素材公开分发授权，已从公开发行源码/插件包/Release.zip 中移除；原始截图仅保留内部备份，不随公开分发。
- `THIRD_PARTY_NOTICES.md` 已包含 KataGo v1.18.2 的 MIT 完整 LICENSE；此前 MPL-2.0 标注为错误，已更正。
- 外部 KataGo 仓库内的第三方组件适用各自许可；本项目不重新授权。

## 历史状态

- R4 基线仍为 `BASELINE_WITH_KNOWN_DEFECTS`。
- G2.1 历史 `ADMISSION_FAIL` 保留；G2.4 性能对照未完成；G2.6 为 `RC_READY`。
- 不自动合并 main、不自动发布。
