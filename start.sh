#!/usr/bin/env bash
# 启动长读 LongRead：在本机开一个静态服务器，并用默认浏览器打开。
#
#   ./start.sh         只有这台电脑自己能访问
#   ./start.sh lan     同一个 Wi-Fi / 局域网里的手机、平板也能访问（会打印出要在手机上输入的网址）
#
# 结束：在这个终端里按 Ctrl+C。换端口：PORT=9000 ./start.sh
set -e
cd "$(dirname "$0")"
PORT="${PORT:-8765}"
URL="http://127.0.0.1:${PORT}/"
BIND="127.0.0.1"

if [ "${1:-}" = "lan" ]; then
  BIND="0.0.0.0"
  # 找出这台电脑在局域网里的地址（192.168.x.x、10.x.x.x、172.16–31.x.x；跳过 docker 之类的虚拟网卡）
  ADDRS="$( (ip -4 -o addr show scope global 2>/dev/null | awk '$2 !~ /^(docker|br-|veth|virbr|lo)/ {print $4}' | cut -d/ -f1; \
             ifconfig 2>/dev/null | awk '/inet / && $2 != "127.0.0.1" {print $2}') \
           | grep -E '^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)' | sort -u )"
  echo "长读 LongRead 正在运行（局域网模式）。"
  echo "  这台电脑上打开：${URL}"
  if [ -n "$ADDRS" ]; then
    echo "  手机、平板连上同一个 Wi-Fi 后，在浏览器里输入："
    for a in $ADDRS; do echo "      http://${a}:${PORT}/"; done
  else
    echo "  没找到局域网地址——这台电脑可能没连 Wi-Fi 或网线。"
  fi
  echo "  注意：这个模式下，同一个网络里的其他人也能打开这个页面（只是程序本身，看不到你的学习记录）。"
  echo "  手机打不开时，多半是电脑的防火墙拦住了 ${PORT} 端口。"
else
  echo "长读 LongRead 正在运行：${URL}"
  echo "想让手机也能用：按 Ctrl+C 结束后改用  ./start.sh lan"
fi
echo "按 Ctrl+C 结束。"
( sleep 1; (xdg-open "$URL" || open "$URL") >/dev/null 2>&1 || true ) &
exec python3 -m http.server "$PORT" --bind "$BIND"
