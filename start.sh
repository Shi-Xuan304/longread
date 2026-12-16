#!/usr/bin/env bash
# 启动长读 LongRead：在本机开一个只供自己访问的静态服务器，并用默认浏览器打开。
# 用法：./start.sh        结束：在这个终端里按 Ctrl+C
set -e
cd "$(dirname "$0")"
PORT="${PORT:-8765}"
URL="http://127.0.0.1:${PORT}/"
echo "长读 LongRead 正在运行：${URL}"
echo "按 Ctrl+C 结束。"
( sleep 1; (xdg-open "$URL" || open "$URL") >/dev/null 2>&1 || true ) &
exec python3 -m http.server "$PORT" --bind 127.0.0.1
