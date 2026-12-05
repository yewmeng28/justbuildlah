#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo "Starting StemCraft Studio..."
echo "  Backend:  http://127.0.0.1:8000"
echo "  Frontend: http://localhost:5173"

trap 'kill 0' EXIT

(
  cd "$ROOT_DIR/backend"
  source .venv/bin/activate
  uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
) &

(
  cd "$ROOT_DIR/frontend"
  npm run dev
) &

wait
