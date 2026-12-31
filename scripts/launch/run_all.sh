#!/bin/bash
set -e

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
case "${1-}" in
    --help) exec cat scripts/runtime/launcher_help.txt ;;
    "") ;;
    *) echo "Unknown option. Use --help for usage." >&2; exit 2 ;;
esac
echo "Legacy Python HTTP service only. Use --help for desktop instructions." >&2

source .venv/Scripts/activate 2>/dev/null || source .venv/bin/activate

printf '%s\n' "Running one-shot schema migration..."
python scripts/runtime/dev.py -- python -m app.runtime_entrypoint migrate

printf '%s\n' "Starting compatibility service on port 8000"
printf '%s\n' "  Core docs:       http://127.0.0.1:8000/docs"
printf '%s\n' "  Knowledge docs:  http://127.0.0.1:8000/kb/docs"
printf '%s\n' "  Research:        mounted internally at /internal/research"
exec python scripts/runtime/dev.py -- python -m app.runtime_entrypoint core
