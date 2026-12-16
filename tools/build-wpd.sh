#!/bin/sh
# 构建 WebPlotDigitizer（v5.4.0）。在 DSHPlot/ 目录下运行：bash tools/build-wpd.sh
set -e

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WPD="$ROOT/WebPlotDigitizer"

# node：用 NODE_BIN（兼容 DSH_NODE_BIN）；否则用 PATH 上的 node；
# DSH 机器在 PATH 没有 node 时退回自带运行时。
if [ -z "${NODE_BIN:-}" ]; then
  NODE_BIN="${DSH_NODE_BIN:-}"
fi
if [ -z "$NODE_BIN" ] && ! command -v node >/dev/null 2>&1; then
  NODE_BIN="$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin"
fi
if [ -n "$NODE_BIN" ] && [ -d "$NODE_BIN" ]; then
  PATH="$NODE_BIN:$PATH"
fi
if ! command -v node >/dev/null 2>&1; then
  echo "node not found. Install Node >= 20 or set NODE_BIN." >&2
  exit 1
fi
# pybabel / python：uv 管理的 .venv；python3 由 tools/bin 垫片转发到 .venv。
PATH="$ROOT/.venv/Scripts:$ROOT/tools/bin:$PATH"
export PATH
chmod +x "$ROOT/tools/bin/python3"

cd "$WPD"
bash build.sh
node node_modules/uglify-js/bin/uglifyjs combined.js -cm -o wpd.min.js
