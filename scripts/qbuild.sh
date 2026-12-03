#!/usr/bin/env sh
# 低 token 构建门禁：完整输出落日志，仅回显错误与结论
set -u
LOG=${1:-/tmp/qbuild.log}
npm run build >"$LOG" 2>&1
code=$?
if [ "$code" -ne 0 ]; then
  echo "BUILD FAIL exit=$code"
  grep -E "error TS|Error:|ERROR|failed|✗" "$LOG" | head -40
  echo "full log: $LOG"
  exit "$code"
fi
grep -E "built in|✓ built" "$LOG" | tail -1
echo "BUILD OK (full log: $LOG)"
