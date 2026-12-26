#!/bin/bash
# 在 game 目录执行 bash sim/all.sh 1000，八个进程各自跑一个配置，按固定顺序输出。
set -eu
if (( $# > 1 )) || ! [[ ${1-1000} =~ ^[0-9]+$ ]]; then
  echo "用法：bash sim/all.sh [种子数]" >&2
  exit 1
fi
out=$(mktemp -d)
trap 'rm -f "$out"/*.md; rmdir "$out"' EXIT
pids=()
for bot in dodge walk normal newbie; do
  for policy in merge stats; do
    node_modules/.bin/tsx sim/index.ts --seeds "${1:-1000}" --config "$bot-$policy" > "$out/$bot-$policy.md" &
    pids+=("$!")
  done
done
result=0
for pid in "${pids[@]}"; do
  wait "$pid" || result=1
done
if [ "$result" -ne 0 ]; then exit 1; fi
for bot in dodge walk normal newbie; do
  cat "$out/$bot-merge.md" "$out/$bot-stats.md"
done
