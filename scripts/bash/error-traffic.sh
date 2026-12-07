#!/usr/bin/env bash
# Sustained HTTP 500 traffic using the deterministic /api/error?force=true endpoint.
# ~10 requests/second of 100% errors -> HighErrorRate goes PENDING within ~10-20s
# and FIRING ~30s later. Default duration: 180s.
#
# Usage:   ./scripts/bash/error-traffic.sh [duration_seconds]
# Env:     BASE_URL (default http://localhost:3000)
# Stop:    press Ctrl+C - the script stops cleanly and prints a summary.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=common.sh
source ./common.sh

DURATION="${1:-${DURATION:-180}}"
require_curl
check_app
install_traps

echo "Error traffic -> ${BASE_URL}/api/error?force=true for ${DURATION}s (watch http://localhost:9090/alerts)"
while keep_running "$DURATION"; do
  hit '/api/error?force=true'
  progress
  sleep 0.1
done
