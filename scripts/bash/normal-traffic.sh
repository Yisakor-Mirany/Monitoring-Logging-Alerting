#!/usr/bin/env bash
# Normal (healthy) background traffic: ~92% fast, ~3% slow, ~5% intermittent-error requests
# at roughly 5 requests/second. Should NOT trigger HighErrorRate or HighLatency.
#
# Usage:   ./scripts/bash/normal-traffic.sh [duration_seconds]     (default 0 = until Ctrl+C)
# Env:     BASE_URL (default http://localhost:3000)
# Stop:    press Ctrl+C - the script stops cleanly and prints a summary.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=common.sh
source ./common.sh

DURATION="${1:-${DURATION:-0}}"
require_curl
check_app
install_traps

echo "Normal traffic -> ${BASE_URL} (duration: $([ "$DURATION" -eq 0 ] && echo 'until Ctrl+C' || echo "${DURATION}s"))"
while keep_running "$DURATION"; do
  roll=$(( RANDOM % 100 ))
  if   [ "$roll" -lt 92 ]; then hit /api/fast
  elif [ "$roll" -lt 95 ]; then hit /api/slow
  else                          hit /api/error
  fi
  progress
  sleep 0.2
done
