#!/bin/sh
# 无头回归探针工作流入口（领域路由/三态结果/可靠度豁免见 README 与 probes.json）。
# 用法：
#   BASE_URL=http://localhost:5174 sh scripts/probes/run.sh
#   sh scripts/probes/run.sh --changed src/data/combatStore.ts --task-type engine-logic
#   sh scripts/probes/run.sh --plan --domain combat-engine
# 前置：dev server 已启动；改了源码先冷重启（见 .monkeycode/MEMORY.md）
set -u
: "${BASE_URL:=http://localhost:5174}"
export BASE_URL QUIET=1
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$DIR/workflow.mjs" "$@"
