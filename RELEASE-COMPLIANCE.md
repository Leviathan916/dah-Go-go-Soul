# GoSoul v0.7.0-rc.1 公开分发合规校正

- 固定基点：`a39589b5d1884bff9e739f2189f13cafa1555562`
- 原 `v0.7.0-rc.1` 本地冻结标签保留，不覆盖、不移动；最终发布标签归属待需求所有者确认。
- 本轮只处理版权声明、分发内容与安装文档；未改业务逻辑、未升级依赖、未启动 Actions、未重复性能测试、未新增验收框架。

## 1. KataGo 许可证更正

核对 `KataGo-v1.18.2.tar.gz` 内 `KataGo-1.18.2/LICENSE` 与本地同版本源码 `/root/katago-src/LICENSE` 内容一致（SHA-256 `ead22455d923920cd152546d89e4f415c94d6b580aa109fda3b57a69c57c32e0`）：

- 上游版本：**v1.18.2**
- 上游许可证：**MIT**（Copyright 2025 David J Wu ("lightvector") and/or other authors）
- 上游 LICENSE 首段同时说明仓库内的 clblast、cutlass、katagocoreml 等第三方组件适用各自许可；本项目不重新授权这些组件。
- 更正此前 `MPL-2.0` 错误标注；完整上游文本保存于：
  - `third_party/KataGo-1.18.2-LICENSE.txt`
  - `packages/deploy/templates/KataGo-1.18.2-LICENSE.txt`
  - `THIRD_PARTY_NOTICES.md` 附录
- `packages/deploy/templates/gtp.cfg` 头注明 KataGo v1.18.2、上游版权及 MIT 完整文本位置。
- 安装器默认/示例/测试及文档中的 KataGo license 元数据改为 `MIT`。

## 2. 插件包

`dsh-gosoul` 与 `dsh-gosoul-ui` 的 tgz 均包含：

- `package/LICENSE`
- `package/THIRD_PARTY_NOTICES.md`
- 对应入口文件与版本 `0.7.0-rc.1`

## 3. 历史截图核对与处理

- 逐张检查 `plugin-host/docs/screenshots/01`–`07` 及仓库内相关记录。
- 仓库中没有截图来源、棋谱授权或背景图片授权记录；截图画面包含历史棋谱界面与背景素材，无法确认公开分发授权。
- 因此 7 张截图全部不进入公开发行资产，并从 `README.md`、`plugin-host/docs/DETAIL*.md` 移除图片引用。
- 原始截图保留在内部备份（`internal-screenshots/` 与旧私有 Release）；公开源码末尾、插件包和 Release.zip 均不含截图。
- Git bundle 为完整历史内部备份（历史中仍包含原截图），不放入公开发行 zip；公开源码归档取合规提交的末尾快照。

## 4. 安装与文件名

- `INSTALL.md` 安装命令改为先解压并进入 `GoSoul-v0.7.0-rc.1`，再使用 `./packages/dsh-gosoul-0.7.0-rc.1.tgz` 与 `./packages/dsh-gosoul-ui-0.7.0-rc.1.tgz`；与 Release.zip 的 `packages/` 结构一致。
- 所有 `THIRD-PARTY-NOTICES` 引用统一为实际文件名 `THIRD_PARTY_NOTICES.md`。

## 5. 验证

- Typecheck、474 项全量测试、58 项定向回归通过。
- 双插件构建；tarball 入口及 LICENSE/THIRD_PARTY_NOTICES 检查。
- 标准离线安装；独立实例真实 DSH 冒烟（认证/加载/导航/KataGo/取消/重分析）通过。
- 源码归档/Git bundle 恢复、SHA-256 与源码差异核对见最终结果报告。
