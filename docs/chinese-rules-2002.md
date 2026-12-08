# 中国围棋竞赛规则（2002 年版）在棋魂中的落地

## 默认值

- 规则：`chinese`
- 贴目：`7.5` 目（黑贴 3¾ 子）
- 新棋盘：空枰、黑先
- 默认棋谱标签：`RU[chinese]`、`KM[7.5]`

SGF 未写 `KM` 时：中国规则默认 7.5，日本规则默认 6.5。  
无效或越界 `KM` 会被忽略，不污染整盘评估。

## 数子法

`packages/board-ui/src/territory.ts` 的 `assessTerritory`：

1. 先按连通块判定死子；
2. 统计双方活子与各自领地；
3. 中国规则下，双方活棋之间的中立空点 `neutralPoints` **各得一半**；
4. 中国规则不计提子，黑方总分 = 活子 + 领地 + 中立点/2，白方同理；
5. `lead = blackScore - whiteScore - komi`。

界面会显示：

```text
2002 数子 · 黑贴 7.5 目 · 公气 N（各半）
```

## 禁止全局同形再现

`packages/core/src/game.ts` 的 `Game.play` / `Game.addBranch`：

- 对 `RU[chinese]` 的落子，比较棋盘与下一手方；
- 若新局面对应此路径上已有局面，返回 `superko`，落子不写入；
- 双击 pass 不触发 superko，避免阻碍“双方连续虚着终局”。

## 连续虚着

UI 在最后两手都是 pass 时显示：

```text
终局（连续虚着）
```

当前没有强制阻止终局后继续研究落子；这是研究/复盘工具的取舍。

## 限制

- SGF 导入仍按宽容模式保留历史非法着法；superko 主要约束新落子。
- KataGo 的 `chinese` 规则名映射为 `area + positional + 不自杀`；具体超级劫判定仍由 KataGo 与本地上层共同保证。
- 终局数子仍是基于 KataGo ownership 的启发式，不是裁判级终局判定。
