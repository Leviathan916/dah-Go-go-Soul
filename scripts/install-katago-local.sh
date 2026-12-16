#!/bin/sh
# 本机一键安装：从已存在的 KataGo 二进制 + 模型生成 Manifest、安装、自检、输出 profile 片段。
# 用法：
#   ./scripts/install-katago-local.sh
#   KATAGO_BIN=/path/katago KATAGO_MODEL=/path/model.bin.gz KATAGO_VERSION=1.18.2 ./scripts/install-katago-local.sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
BIN="${KATAGO_BIN:-/root/katago/katago}"
MODEL="${KATAGO_MODEL:-/sdcard/katago/g170-b6c96.bin.gz}"
VER="${KATAGO_VERSION:-1.18.2}"
OS="${KATAGO_OS:-linux}"
ARCH="${KATAGO_ARCH:-arm64}"
ABI="${KATAGO_ABI:-gnu}"
BACKEND="${KATAGO_BACKEND:-cpu}"
DEST="${GOSOUL_RUNTIME:-$HOME/.gosoul/runtime}"
CACHE="${GOSOUL_CACHE:-$HOME/.gosoul/cache}"
MANIFESTS="${GOSOUL_MANIFESTS:-$HOME/.gosoul/manifests}"

[ -x "$BIN" ] || { echo "找不到可执行的 KataGo：$BIN" >&2; exit 2; }
[ -f "$MODEL" ] || { echo "找不到模型：$MODEL" >&2; exit 2; }
mkdir -p "$MANIFESTS" "$DEST" "$CACHE"
MODEL_ID=$(basename "$MODEL" | sed 's/\.bin\.gz$//; s/[^A-Za-z0-9._-]/-/g')

node --import tsx "$ROOT/packages/deploy/src/cli.ts" manifest-engine \
  --file "$BIN" --version "$VER" --os "$OS" --arch "$ARCH" --abi "$ABI" --backend "$BACKEND" \
  --license MPL-2.0 --project KataGo --upstream https://github.com/lightvector/KataGo \
  --out "$MANIFESTS/engine-$MODEL_ID.json"

node --import tsx "$ROOT/packages/deploy/src/cli.ts" manifest-model \
  --file "$MODEL" --id "$MODEL_ID" --version "local-$(date +%Y%m%d)" \
  --license "KataGo model (see upstream)" --project KataGo --upstream https://katagotraining.org/ \
  --out "$MANIFESTS/model-$MODEL_ID.json"

node --import tsx "$ROOT/packages/deploy/src/cli.ts" install \
  --engine "$MANIFESTS/engine-$MODEL_ID.json" --model "$MANIFESTS/model-$MODEL_ID.json" \
  --dest "$DEST" --cache "$CACHE" --threads 2/2 --visits 64

INSTALL_DIR=$(node -e "const fs=require('fs');const r=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));process.stdout.write(r.engines[0].installDir)" "$HOME/.gosoul/engines.json")
echo
echo "安装目录：$INSTALL_DIR"
node --import tsx "$ROOT/packages/deploy/src/cli.ts" profile-config --install-dir "$INSTALL_DIR"
