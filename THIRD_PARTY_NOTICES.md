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
- 本发布包的 npm 依赖清单由 `package-lock.json` 实际元数据生成，共 96 项；许可证分布：MIT × 89、BSD-2-Clause × 2、BlueOak-1.0.0 × 1、ISC × 1、BSD-3-Clause × 1、Apache-2.0 × 2。完整清单见文末附录。
- 本发布包不包含 `node_modules`、KataGo 二进制或模型权重；npm 清单用于授权核对与源码可复现构建，不表示这些包随发布包分发。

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


## Appendix: npm dependency licenses (generated from package-lock.json)

- @esbuild/aix-ppc64@0.25.12 — MIT
- @esbuild/android-arm@0.25.12 — MIT
- @esbuild/android-arm64@0.25.12 — MIT
- @esbuild/android-x64@0.25.12 — MIT
- @esbuild/darwin-arm64@0.25.12 — MIT
- @esbuild/darwin-x64@0.25.12 — MIT
- @esbuild/freebsd-arm64@0.25.12 — MIT
- @esbuild/freebsd-x64@0.25.12 — MIT
- @esbuild/linux-arm@0.25.12 — MIT
- @esbuild/linux-arm64@0.25.12 — MIT
- @esbuild/linux-ia32@0.25.12 — MIT
- @esbuild/linux-loong64@0.25.12 — MIT
- @esbuild/linux-mips64el@0.25.12 — MIT
- @esbuild/linux-ppc64@0.25.12 — MIT
- @esbuild/linux-riscv64@0.25.12 — MIT
- @esbuild/linux-s390x@0.25.12 — MIT
- @esbuild/linux-x64@0.25.12 — MIT
- @esbuild/netbsd-arm64@0.25.12 — MIT
- @esbuild/netbsd-x64@0.25.12 — MIT
- @esbuild/openbsd-arm64@0.25.12 — MIT
- @esbuild/openbsd-x64@0.25.12 — MIT
- @esbuild/openharmony-arm64@0.25.12 — MIT
- @esbuild/sunos-x64@0.25.12 — MIT
- @esbuild/win32-arm64@0.25.12 — MIT
- @esbuild/win32-ia32@0.25.12 — MIT
- @esbuild/win32-x64@0.25.12 — MIT
- @exodus/bytes@1.16.0 — MIT
- @types/jsdom@30.0.0 — MIT
- @types/jsdom/node_modules/undici-types@8.14.1 — MIT
- @types/node@22.20.7 — MIT
- @types/react@19.3.3 — MIT
- @types/react-dom@19.3.0 — MIT
- @types/tough-cookie@4.0.5 — MIT
- bcp-47@2.1.2 — MIT
- bcp-47-match@2.0.3 — MIT
- csstype@3.2.4 — MIT
- data-urls@8.0.0 — MIT
- decimal.js@10.6.0 — MIT
- entities@9.0.0 — BSD-2-Clause
- esbuild@0.25.12 — MIT
- fsevents@2.3.3 — MIT
- html-encoding-sniffer@7.0.0 — MIT
- is-alphabetical@2.0.1 — MIT
- is-alphanumerical@2.0.1 — MIT
- is-decimal@2.0.1 — MIT
- is-potential-custom-element-name@1.0.1 — MIT
- jsdom@31.0.1 — MIT
- lru-cache@11.5.4 — BlueOak-1.0.0
- parse5@8.1.1 — MIT
- parse5-parser-stream@8.1.1 — MIT
- punycode@2.3.1 — MIT
- react@19.3.1 — MIT
- react-dom@19.3.1 — MIT
- saxes@6.0.0 — ISC
- scheduler@0.28.0 — MIT
- tldts@7.6.6 — MIT
- tldts-core@7.6.6 — MIT
- tough-cookie@6.1.0 — BSD-3-Clause
- tr46@7.0.0 — MIT
- tsx@4.23.15 — MIT
- tsx/node_modules/@esbuild/aix-ppc64@0.28.2 — MIT
- tsx/node_modules/@esbuild/android-arm@0.28.2 — MIT
- tsx/node_modules/@esbuild/android-arm64@0.28.2 — MIT
- tsx/node_modules/@esbuild/android-x64@0.28.2 — MIT
- tsx/node_modules/@esbuild/darwin-arm64@0.28.2 — MIT
- tsx/node_modules/@esbuild/darwin-x64@0.28.2 — MIT
- tsx/node_modules/@esbuild/freebsd-arm64@0.28.2 — MIT
- tsx/node_modules/@esbuild/freebsd-x64@0.28.2 — MIT
- tsx/node_modules/@esbuild/linux-arm@0.28.2 — MIT
- tsx/node_modules/@esbuild/linux-arm64@0.28.2 — MIT
- tsx/node_modules/@esbuild/linux-ia32@0.28.2 — MIT
- tsx/node_modules/@esbuild/linux-loong64@0.28.2 — MIT
- tsx/node_modules/@esbuild/linux-mips64el@0.28.2 — MIT
- tsx/node_modules/@esbuild/linux-ppc64@0.28.2 — MIT
- tsx/node_modules/@esbuild/linux-riscv64@0.28.2 — MIT
- tsx/node_modules/@esbuild/linux-s390x@0.28.2 — MIT
- tsx/node_modules/@esbuild/linux-x64@0.28.2 — MIT
- tsx/node_modules/@esbuild/netbsd-arm64@0.28.2 — MIT
- tsx/node_modules/@esbuild/netbsd-x64@0.28.2 — MIT
- tsx/node_modules/@esbuild/openbsd-arm64@0.28.2 — MIT
- tsx/node_modules/@esbuild/openbsd-x64@0.28.2 — MIT
- tsx/node_modules/@esbuild/openharmony-arm64@0.28.2 — MIT
- tsx/node_modules/@esbuild/sunos-x64@0.28.2 — MIT
- tsx/node_modules/@esbuild/win32-arm64@0.28.2 — MIT
- tsx/node_modules/@esbuild/win32-ia32@0.28.2 — MIT
- tsx/node_modules/@esbuild/win32-x64@0.28.2 — MIT
- tsx/node_modules/esbuild@0.28.2 — MIT
- typescript@5.9.3 — Apache-2.0
- undici@8.14.1 — MIT
- undici-types@6.21.0 — MIT
- w3c-xmlserializer@6.0.0 — MIT
- webidl-conversions@8.0.1 — BSD-2-Clause
- whatwg-mimetype@5.0.0 — MIT
- whatwg-url@17.3.0 — MIT
- xml-name-validator@5.0.0 — Apache-2.0
- xmlchars@2.2.0 — MIT
