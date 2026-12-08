# 棋力校准 v2：训练权重首轮

- 日期：2026-12-08
- 目标：不再把职业/高段棋手稳定误报为业余 5–6 段；用真实对局库训练可解释的发挥水准权重。
- 数据：`/sdcard/dsh/dataset/calibration-corpus-formal/`，5k / 1k / 2d / 5d / 8d 各 15 盘；抽 5 盘/档，共 25 盘，50 visits，得到 50 个有效棋手样本。
- 特征：平均目差损失、好手率、一选吻合、平均胜率损失、恶手/失误/小失误率、最佳手率、局面复杂度、精度压力、战术波动。
- 模型：标准化 + 岭回归 + 5 折交叉验证；权重/均值/尺度/MAE 全部写入 profile。
- 结果：

```text
样本 50
5-fold MAE 3.50 级
±1 级命中 20.0%
```

结论：**不达标，未启用**。8d 样本仍被压到接近 5d，说明只靠 50 visits 的全局统计特征无法可靠区分 1k/2d/5k，也无法稳定区分 5d/8d。

## 已落地的保护

- `estimateStrength` 在以下情况**不再输出绝对段位**：
  - 没有校准 profile；
  - profile 没有可靠模型；
  - 模型 5-fold MAE > 1.5 或 ±1 级命中 < 60%。
- 输出改为「未校准（仅评估发挥质量）」，只给有效手数、好手率等质量指标，避免把职业棋手误标成 5–6 段。
- 训练管线保留：`scripts/calibrate-strength.ts`（抽特征）→ `scripts/train-strength-model.ts`（训练）→ `scripts/emit-strength-profile.ts`（生成 TS profile）。

## 下一步

要真正恢复绝对段位，至少需要：

1. 每档 20–30 盘、与复盘 production 相同的 50 visits（当前只有 5 盘/档）；
2. 加入分阶段特征（布局/中盘/官子）和每局对手强度；
3. 用职业/高段独立测试集做 holdout，而不是只看训练集分桶；
4. 通过 MAE ≤1.5 级、±1 级 ≥60% 门槛后才接入 UI。

当前 UI 显示的是**发挥质量 + 已知棋手段位**，不再生成不可靠的绝对段位。

## 产物

- `docs/strength-calibration-samples-50.json`：50 个原始 feature 样本（不含棋手姓名）。
- `docs/strength-calibration-v2-experimental.json`：首轮权重与验证指标；**未启用**。
