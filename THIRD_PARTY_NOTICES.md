# Third-Party Notices

GoSoul 自研代码采用 MIT License（见 `LICENSE`）。以下第三方组件/资源不随本项目重新授权。

## KataGo

- 项目：KataGo — https://github.com/lightvector/KataGo
- 许可证：**MPL-2.0**
- 使用方式：本项目不修改、不重新分发 KataGo 二进制；安装器可由用户提供本地构建，或从用户配置的、经校验的来源获取。
- 本仓库中的 `packages/deploy/templates/gtp.cfg` 派生自 KataGo `cpp/configs/gtp_example.cfg`，遵循 MPL-2.0；文件头部已注明来源。

## 神经网络模型

- 模型权重（如 `g170-b6c96`）由 KataGo 社区/训练项目发布，**不在本仓库中分发**。
- 模型许可证与使用条款以模型发布方为准；安装器只记录用户所提供模型的来源与 SHA-256。

## DeepSeek Harness (DSH)

- 插件宿主与 Agent 运行时，遵循其自身许可证。
- 本仓库不包含 DSH 源码。

## Node.js / 第三方 npm 依赖

- 依赖清单见 `package-lock.json`；各依赖遵循其自身许可证。

## StoneBase / 参考截图

- README/插件预览图为 GoSoul 原创 SVG 示意，不包含 StoneBase 截图或品牌素材。

如你认为某处归属/许可证标注有误，请提 issue，我们会更正。

## MakaGO / 死活题库

- 本仓库不分发 MakaGO 的 26,000 题原始数据，也不分发《玄玄棋经》《发阳论》《赵治勋死活辞典》等题集。
- 用户通过「本地 SGF / collections.json / Release 下载」导入的题库，其版权、许可证与使用范围由用户与题库发布方负责。
- `packages/tsumego/src/builtin-pack.ts` 中的 10 道内置示例题为本项目自写/整理的规则自检题，随本项目以 MIT 授权；它们不是职业题库，也不构成对任何题集的复制。

## OGS / 野狐 / 弈客 / 星阵 / KGS 接口

- 链接导入只读取用户提供的公开页面或公开接口，不绕过登录、验证码或访问控制。
- 各平台页面、接口与棋谱数据的版权/服务条款由平台方所有；本项目的适配器不重新授权这些数据。
