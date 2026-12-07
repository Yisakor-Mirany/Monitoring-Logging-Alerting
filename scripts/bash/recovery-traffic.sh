#!/usr/bin/env bash
# Recovery traffic: healthy, fast requests only (~5 requests/second).
# Run it after stopping the error/latency scripts. Once the 1-minute windows no longer
# contain the bad traffic (about 60-90s), alerts return to INACTIVE and Alertmanager sends
# a "resolved" notification to the webhook receiver. Default duration: 120s.
#
# Usage:   ./scripts/bash/recovery-traffic.sh [duration_seconds]
# Env:     BASE_URL (default http://localhost:3000)
# Stop:    press Ctrl+C - the script stops cleanly and prints a summary.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=common.sh
source ./common.sh

DURATION="${1:-${DURATION:-120}}"
require_curl
check_app
install_traps

echo "Recovery traffic -> ${BASE_URL}/api/fast for ${DURATION}s"
while keep_running "$DURATION"; do
  hit /api/fast
  progress
  sleep 0.2
done
