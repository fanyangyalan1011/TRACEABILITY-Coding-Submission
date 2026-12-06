#!/bin/zsh
set -e
TASK_ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$TASK_ROOT/local_interface"
TASK_PYTHON="/Library/Frameworks/Python.framework/Versions/3.12/bin/python3"
if [[ ! -x "$TASK_PYTHON" ]]; then
  TASK_PYTHON="$(command -v python3.12)"
fi
"$TASK_PYTHON" -m venv --system-site-packages .venv
.venv/bin/python -m pip install -r requirements.txt
print "Setup complete. Double-click Start_TRACEABILITY.command."
read "?Press Return to close."
