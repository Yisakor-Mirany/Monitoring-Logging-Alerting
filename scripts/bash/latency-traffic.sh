#!/usr/bin/env bash
# Sustained high-latency traffic: WORKERS parallel loops calling /api/slow (~800ms each),
# about 10 requests/second in total, so p95 latency is well above 500ms with plenty of volume.
# HighLatency goes PENDING within ~10-20s and FIRING ~30s later. Default duration: 180s.
#
# Usage:   ./scripts/bash/latency-traffic.sh [duration_seconds]
# Env:     BASE_URL (default http://localhost:3000), WORKERS (default 8)
# Stop:    press Ctrl+C - all background workers are stopped and a summary is printed.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=common.sh
source ./common.sh

DURATION="${1:-${DURATION:-180}}"
WORKERS="${WORKERS:-8}"
require_curl
check_app
install_traps

worker() {
  while keep_running "$DURATION"; do
    hit /api/slow
  done
}

echo "Latency traffic -> ${BASE_URL}/api/slow with ${WORKERS} workers for ${DURATION}s (watch http://localhost:9090/alerts)"
for _ in $(seq 1 "$WORKERS"); do
  worker &
done

while keep_running "$DURATION"; do
  progress
  sleep 1
done
wait
