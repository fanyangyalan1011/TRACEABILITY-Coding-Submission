#!/bin/zsh
TASK_ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$TASK_ROOT/local_interface"
if [[ -x .venv/bin/python ]]; then
  TASK_PYTHON="$TASK_ROOT/local_interface/.venv/bin/python"
elif [[ -x /Library/Frameworks/Python.framework/Versions/3.12/bin/python3 ]]; then
  TASK_PYTHON="/Library/Frameworks/Python.framework/Versions/3.12/bin/python3"
else
  TASK_PYTHON="$(command -v python3)"
fi
"$TASK_PYTHON" launch.py
