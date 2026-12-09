# 规则自动识别、让先/让子与自定义贴目

> 对应实现：`packages/core/src/rules.ts` 的 `resolveGameRules`、`packages/core/src/game-tree.ts` 与
> `packages/suite/src/rpc/host.ts`。默认中国规则仍按《中国围棋竞赛规则（2002 年版）》。

## 1. 判定优先级

| 优先级 | 棋谱信息 | 结果 |
| --- | --- | --- |
| 1 | 明确 `RU[Chinese]` / `RU[日本]` / `RU[Korean]` 等 | 按 RU 识别；韩国底层映射日本，展示保留韩国 |
| 2 | `HA[n]`，`n >= 2` 或 `AB[...]` 让子布局 | 让子局；中国规则；白方先行（除非 `PL` 另有指定） |
| 3 | 无 `HA`、`KM[0]`、黑先 | 让先；中国规则；0 贴目 |
| 4 | 无 RU，有 `KM[7.5]` | 中国规则 |
| 5 | 无 RU，有其它明确 KM（如 6.5 / 5.5） | 日本/日韩规则 |
| 6 | 无法判断 | 回退中国 7.5，并记录 warning |

**明确 KM 始终优先于默认贴目。** `KM[6.5]` 的日本棋谱不会被强制改成 7.5；`KM[0]` 的让子/让先棋谱也不会被强制改成 7.5。

## 2. 规则默认贴目

| 规则 | 未写 KM 时 |
| --- | --- |
| 中国（2002） | 7.5 |
| 日本 | 6.5 |
| 韩国（展示） | 6.5，底层日本数目法 |
| 让子 | 0.5（保留棋谱显式 KM；`KM[0]` 仍是 0） |
| 让先 | 0 |

## 3. 让先 / 让子

### 让先

```sgf
(;GM[1]SZ[19]KM[0];B[pd];W[dd])
```

- 无 HA
- 黑先
- 贴目 0
- 工作台标记「让先」

### 让子

```sgf
(;GM[1]SZ[19]HA[2]KM[0]AB[pd][dp]PL[W];W[dd])
```

- `HA[n]`：让子数
- `AB[...]`：让子摆放点
- `PL[W]`：白方先行；缺省时让子局默认白先
- 保留显式 `KM[0]`
- 工作台标记「让 N 子」

### 让子缺少 AB

保留既有兼容行为：

- 按标准让子星位自动补全
- 写入 warning
- 中文提示：「让 N 子未提供 AB 摆子，已按标准星位补全」
- 不直接拒绝加载

### HA 与 AB 数量不一致

- 只警告
- 以棋谱实际 AB 摆子为准
- 不静默修改棋谱

## 4. 韩国规则

- `RU[Korean]` / `RU[韩国]` 识别为韩国展示
- 底层引擎规则映射为 `japanese`（日韩数目法一致）
- UI 显示「韩国规则 · 贴 6.5 目」
- SGF 往返保留原始 `RU[Korean]`

## 5. 日韩数目法

`packages/board-ui/src/territory.ts`：

```text
黑分 = 黑地 + 黑提子 + 白死子
白分 = 白地 + 白提子 + 黑死子
lead = 黑分 - 白分 - komi
```

不计公气，不使用中国规则的中立点各半。

## 6. 自定义贴目

工作台顶栏与「我的 → 当前棋局规则与贴目」均支持：

- 0 / 0.5 / 5.5 / 6.5 / 7.5 / 8.0 等
- 范围 `-100 .. 100`
- 规则切换时，未手动改过贴目 → 按规则联动默认值
- 用户手动改过贴目 → 不覆盖，并标记「手动贴目」
- 修改后递增 `analysisRevision`，旧评估标为 stale，触发重算
- 自定义贴目随棋谱保存/导出

## 7. 相关测试

```bash
node --import tsx --test packages/core/test/rules-config.test.ts
node --import tsx --test packages/suite/test/library-rpc.test.ts
node --import tsx --test packages/board-ui/test/settings-panel.test.ts
```

完整验收：

```bash
npm run typecheck
npm test
npm run build:ui
npm run build:bundles
```
