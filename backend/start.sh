#!/usr/bin/env sh
set -eu

echo "Running Alembic migrations..."
alembic upgrade head

echo "Importing dataset idempotently..."
python -m app.dataset.cli --data-dir "${DATASET_DIR:-/app/data/twiggy_genie_v1}"

echo "Starting Twiggy Genie API + MCP server on port ${PORT:-8000}..."
exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
