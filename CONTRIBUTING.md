# 贡献指南

感谢你愿意一起把棋魂做好。提交 PR 即表示你同意以本仓库的 **MIT License** 授权你的贡献，并确认你有权提交相关代码/数据。

## 开始之前

- 先搜索 issue/PR，避免重复。
- 安全问题不要公开提 issue，按 [SECURITY.md](SECURITY.md) 私报。
- 不要提交 API Key、token、私人棋谱、模型文件、训练数据或含个人路径的截图。
- 第三方代码、题库、图片必须注明来源与许可证，并更新 `THIRD_PARTY_NOTICES.md`。

## 分支与提交

- 一个 PR 只做一件事；接口变更单独 PR。
- 提交信息说明「为什么」，而不只是「改了什么」。
- 建议提交前 rebase 到最新 `main`。

## 必须通过的检查

```bash
npm run typecheck
npm test
npm run build:ui
npm run build:bundles
```

真实引擎相关改动另需跑：

```bash
node --import tsx scripts/smoke-katago.ts
```

## 代码边界

- 跨模块/跨进程契约在 `packages/contracts`，字段只增不删；删除或改义必须提升 `CONTRACT_VERSION` 并附迁移说明。
- 修改 `packages/core` / `packages/engine` 公共接口，需要说明影响范围、兼容方案与新增测试。
- 黑白颜色映射、坐标转换、ownership 符号、规则/贴目映射、SGF 顺序、劫争/提子、分析版本对应关系属于高风险区域，必须补边界测试。
- UI 只通过 `docs/ui-api.md` 访问宿主；不得在 UI 内实现棋规，不得注册全屏遮罩或覆盖宿主全局样式。
- UI 与宿主是两个包；UI 被禁用后，Agent 工具必须照常工作。
- 分析数字必须来自引擎/报告；不得伪造胜率、目差、进度、棋力或题库内容。

## 新增平台/题库适配

- 链接导入必须走 `packages/kifu-adapter` 的 SSRF 防护，不接受任意本地/内网 URL。
- 平台页面需要登录/JS 渲染时，明确报错并引导用户导出 SGF，不做无头爬取。
- 题库包必须带真实 SHA-256、许可证与 provenance；没有真实样本时不得声称已验证。

## 发布

维护者按 `CHANGELOG.md` 更新版本、打 tag，并附构建产物与第三方声明。未完成能力留在 roadmap，不写进当前版本承诺。
