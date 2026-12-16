# 安装与使用

## 前置条件（必须自备）

- Node.js ≥ 20
- 一份可执行的 KataGo（当前设备为 v1.18.2，Eigen CPU，Linux ARM64）
- 一份模型 `.bin.gz`
- 可选：已有 analysis.cfg（安装器会生成新的）

## 方式 A：本机一键安装（local 资源）

```bash
cd gosoul
npm install

# 默认读取 /root/katago/katago 与 /sdcard/katago/g170-b6c96.bin.gz
./scripts/install-katago-local.sh

# 或显式指定
KATAGO_BIN=/path/katago \
KATAGO_MODEL=/path/model.bin.gz \
KATAGO_VERSION=1.18.2 \
./scripts/install-katago-local.sh
```

脚本会：

1. 从真实文件生成 Engine/Model Manifest（SHA-256、大小、来源）；
2. 安装到 `~/.gosoul/runtime/katago-<ver>-<backend>-<model>`；
3. 生成 analysis.cfg / gtp.cfg / engine-config.json；
4. 启动真实引擎做一次分析 + GTP 握手；
5. 写安装/环境/校验报告并注册；
6. 打印可直接粘贴到 profile 的配置片段。

## 方式 B：CLI 分步

```bash
node --import tsx packages/deploy/src/cli.ts detect --json
node --import tsx packages/deploy/src/cli.ts manifest-engine \
  --file /path/katago --version 1.18.2 --os linux --arch arm64 --abi gnu --backend cpu \
  --license MPL-2.0 --out /tmp/engine.json
node --import tsx packages/deploy/src/cli.ts manifest-model \
  --file /path/model.bin.gz --id my-model --version 1 --license "see upstream" --out /tmp/model.json
node --import tsx packages/deploy/src/cli.ts install \
  --engine /tmp/engine.json --model /tmp/model.json \
  --dest ~/.gosoul/runtime --cache ~/.gosoul/cache
```

离线（缓存已命中）：

```bash
node --import tsx packages/deploy/src/cli.ts install ... --offline
```

## 接入 DSH 插件

```bash
node --import tsx packages/deploy/src/cli.ts profile-config \
  --install-dir ~/.gosoul/runtime/katago-1.18.2-cpu-my-model
```

把输出的 `- id: gosoul-suite` 段追加到 profile 的 `cordis.patch.yml`，重启 DSH。

## 独立服务

安装完成后，把 `engine-config.json` 的路径填进 `configs/gosoul.example.json`：

```bash
scripts/gosoul-service.sh start
curl -s http://127.0.0.1:34102/health
```

## 验收

```bash
node --import tsx packages/deploy/src/cli.ts status --install-dir <dir>
node --import tsx packages/deploy/src/cli.ts verify --install-dir <dir>
node --import tsx packages/deploy/src/cli.ts selftest --install-dir <dir>
```
