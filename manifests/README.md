# Manifests

Manifest 是安装器识别资源的唯一依据。每个资源至少包含：

- `kind`：`engine` / `model`
- `id` / `version` / `filename`
- `size` / `sha256`（真实文件计算，禁止占位符）
- `source`：`local` 或 `http(s)` URL
- `license` 与 `provenance`
- 引擎额外需要 `platform` + `backend` + `compatibility`

## 生成

```bash
node --import tsx packages/deploy/src/cli.ts manifest-engine --file /path/katago --version 1.18.2 --os linux --arch arm64 --abi gnu --backend cpu --license MPL-2.0 --out engine.json
node --import tsx packages/deploy/src/cli.ts manifest-model --file /path/model.bin.gz --id my-model --version 1 --license "see upstream" --out model.json
```

## 示例

`examples/` 下是**不可直接使用**的模板（含占位符，校验会拒绝）。
真实可用的 Manifest 应由维护者在验证平台/哈希/许可证后录入；不得编造下载地址或校验值。

## 已验证的本机资源

本机安装使用 `/root/.gosoul/manifests/` 下由真实文件生成的 Manifest（不入库）：

- KataGo 1.18.2 Linux ARM64 CPU：`a2d67a06…691b`
- g170-b6c96：`f5d32604…d38d`
