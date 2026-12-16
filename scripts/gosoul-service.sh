#!/bin/sh
# GoSoul 独立服务（可选、按需启动；容器没有 systemd，所以用 nohup）
# 用法：
#   GOSOUL_CONFIG=/path/gosoul.json scripts/gosoul-service.sh start
#   scripts/gosoul-service.sh status|stop
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
STATE_DIR="${GOSOUL_STATE_DIR:-$HOME/.gosoul}"
PID_FILE="$STATE_DIR/service.pid"
LOG_FILE="$STATE_DIR/service.log"
CONFIG="${GOSOUL_CONFIG:-$STATE_DIR/gosoul.json}"

mkdir -p "$STATE_DIR"
running() { [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; }

case "${1:-}" in
  start)
    if running; then echo "已在运行：pid $(cat "$PID_FILE")"; exit 0; fi
    [ -f "$CONFIG" ] || { echo "缺少配置：$CONFIG（可复制 configs/gosoul.example.json）"; exit 2; }
    nohup node --import tsx "$ROOT/packages/service-server/src/bin.ts" --config "$CONFIG" >>"$LOG_FILE" 2>&1 &
    echo $! >"$PID_FILE"
    sleep 1
    if running; then echo "已启动：pid $(cat "$PID_FILE")，日志 $LOG_FILE"; else echo "启动失败，看 $LOG_FILE"; exit 1; fi
    ;;
  stop)
    if ! running; then echo "未运行"; rm -f "$PID_FILE"; exit 0; fi
    PID=$(cat "$PID_FILE")
    kill "$PID" 2>/dev/null || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do running || break; sleep 0.5; done
    running && { echo "还在运行：$PID"; exit 1; }
    rm -f "$PID_FILE"; echo "已停止"
    ;;
  status)
    if running; then echo "运行中：pid $(cat "$PID_FILE")，配置 $CONFIG"; else echo "未运行"; fi
    ;;
  *)
    echo "用法：$0 start|status|stop（GOSOUL_CONFIG 指定配置）"; exit 2
    ;;
esac
