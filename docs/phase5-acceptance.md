# Phase 5：质量与性能验收报告

- 日期：2026-12-09（Asia/Shanghai）
- 环境：Android proot arm64 · Node.js v22.23.2 · 本地 KataGo
- 基线：Phase 4 完成，311/311 测试；本阶段 **314/314**
- 范围：测试矩阵、真实引擎基准、LLM 延迟/Token、EvalCache 命中率
- 未包含：PlayerModel（按规范延后，需多盘稳定统计）

## 1. 测试矩阵

| 类别 | 覆盖 | 结果 |
| --- | --- | --- |
| 标准 19 路 SGF | 常规对局、节点提取 | 通过 |
| 多变化 SGF | 主线与分支节点独立提取 | 通过 |
| 截断 SGF | 缺少右括号仍可解析 | 通过 |
| 非 19 路 | 9 路、13 路，boardSize/坐标校验 | 通过 |
| 布局阶段 | `opening` 分类入口 | 通过 |
| 中盘阶段 | `middlegame` 分类入口 | 通过 |
| 官子阶段 | `endgame` 分类入口 | 通过 |
| 8 项幻觉对抗 | 伪造百分比、坐标、访问数、revision、scope 等 | 全部拒绝 |

新增测试文件：

```text
packages/commentary/test/phase5-matrix.test.ts
```

8 项对抗用例包括：

1. `evidenceRef.visits` 被伪造
2. `analysisRevision` 过期
3. `docEpoch` 过期
4. 自由文本伪造胜率百分比
5. 自由文本伪造 GTP 坐标
6. `recommendedMove` 不在候选
7. `actualMove` 与证据不一致
8. `scope` 非法

## 2. 真实基准

在一台 Android 手机上，KataGo 本地引擎：

| 项目 | 样本 | 结果 |
| --- | --- | --- |
| SGF 标准解析 | 1000 次 | 124.98 ms（0.12 ms/次） |
| SGF 截断解析 | 1000 次 | 153.28 ms（0.15 ms/次） |
| Commentary 确定性 task | 500 次 | 29.65 ms（0.06 ms/次） |
| KataGo 扫描 | 21 个局面 × 20 visits | 2664.26 ms |
| 整盘快速复盘 | 20 手，quick 10 / deep 20 | 3121.38 ms |
| EvalCache 覆盖 | 21 个节点 | 21/21（100%） |
| LLM 连接测试 | 1 次真实请求 | 912.02 ms · 87 tokens |
| Commentary + LLM | 1 次真实讲解 | 4642.05 ms |

说明：

- SGF、Commentary、缓存覆盖是可重复的本地数据；
- KataGo 与 LLM 是真实网络/进程调用，单次样本，延迟受设备与网络影响；
- LLM 连接测试使用 `deepseek-flash`，真实返回 HTTP 200；
- Commentary 真实讲解返回 `CommentaryResult`，证据校验 0 violations；
- 未记录完整 Commentary prompt 的 token 数，仅记录连接测试的 token。

## 3. 验收命令

```text
npm run typecheck   通过
npm test            314/314 通过
npm run build:ui    通过
npm run build:bundles 通过
```

## 4. 结论

Phase 5 的测试矩阵、幻觉拦截、真实 KataGo 基准和 LLM 端到端链路均已跑通。

**不启动 PlayerModel。** 原因：

- 当前没有稳定的多盘、按段位分层的长期样本；
- 单盘直接定段会重演“职业被评五六段”的错误；
- 需要先积累多盘数据，再做分布统计和 holdout。

## 5. 已知缺口

- 未做 Android 真机上的完整 UI 人工巡检（本阶段是编译/接口/测试验收）。
- Commentary 基准使用合成评估数据，不代表真实棋局讲解质量。
- LLM 只做了 1 次真实连接和 1 次真实讲解；未做并发、限流、失败重试压力测试。
- 未测 50 visits 的全盘 production 复盘耗时。
- PlayerModel 未实现。

## 6. 建议下一版本

建议以 `v0.6.0` 作为 Commentary Engine 首个可用版本，发布前补：

1. 真机 UI 巡检；
2. 50 visits 全盘实测；
3. 真实 LLM 讲解 10 局抽样，记录延迟/Token/失败率；
4. 失败重试与限流压力测试。
