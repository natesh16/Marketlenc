#!/bin/sh
set -eu

export API_PORT="${PORT:-${API_PORT:-5000}}"
export PYTHON_SERVICE_URL="${PYTHON_SERVICE_URL:-http://127.0.0.1:8001}"
export CLIENT_DIST="${CLIENT_DIST:-/app/client/dist}"

cd /app/python-service
python -m uvicorn app.main:app --host 127.0.0.1 --port 8001 --proxy-headers &
PY_PID=$!

cleanup() {
  kill -TERM "$PY_PID" 2>/dev/null || true
  wait "$PY_PID" 2>/dev/null || true
}
trap cleanup INT TERM

cd /app/server
node dist/index.js &
NODE_PID=$!

wait "$NODE_PID"
STATUS=$?
cleanup
exit "$STATUS"
