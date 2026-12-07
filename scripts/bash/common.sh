#!/usr/bin/env bash
# Shared helpers for the traffic scripts. Sourced, not executed directly.

BASE_URL="${BASE_URL:-http://localhost:3000}"
BASE_URL="${BASE_URL%/}"

RESULTS_FILE="$(mktemp "${TMPDIR:-/tmp}/traffic-results.XXXXXX")"
START_SECONDS=$SECONDS

require_curl() {
  if ! command -v curl >/dev/null 2>&1; then
    echo "ERROR: curl is required but was not found in PATH." >&2
    exit 1
  fi
}

check_app() {
  if ! curl -fsS --max-time 5 "${BASE_URL}/health" >/dev/null 2>&1; then
    echo "ERROR: ${BASE_URL}/health is not reachable. Start the stack first: docker compose up -d --build" >&2
    exit 1
  fi
}

# hit <path>  -> performs one GET and appends the HTTP status code (000 = network error) to RESULTS_FILE
hit() {
  local code
  code="$(curl -s -o /dev/null --max-time 10 -w '%{http_code}' "${BASE_URL}$1" 2>/dev/null || true)"
  echo "${code:-000}" >>"$RESULTS_FILE"
}

print_summary() {
  local total elapsed
  total="$(wc -l <"$RESULTS_FILE" | tr -d ' ')"
  elapsed=$(( SECONDS - START_SECONDS ))
  echo
  echo "---- Summary: ${total} requests in ${elapsed}s ----"
  if [ "$total" -gt 0 ]; then
    sort "$RESULTS_FILE" | uniq -c | awk '{ printf "  HTTP %s: %s\n", $2, $1 }'
  fi
}

progress() {
  [ -t 1 ] || return 0   # only draw the live counter in an interactive terminal
  local total
  total="$(wc -l <"$RESULTS_FILE" | tr -d ' ')"
  printf '\r[%4ss] requests sent: %s' "$(( SECONDS - START_SECONDS ))" "$total"
}

# Stops background workers, prints the summary and removes the temp file.
cleanup() {
  trap - INT TERM EXIT
  local pids
  pids="$(jobs -p)"
  if [ -n "$pids" ]; then
    # shellcheck disable=SC2086
    kill $pids 2>/dev/null || true
    wait 2>/dev/null || true
  fi
  print_summary
  rm -f "$RESULTS_FILE"
}

install_traps() {
  trap 'echo; echo "Stopping (Ctrl+C received)..."; cleanup; exit 130' INT TERM
  trap cleanup EXIT
}

# keep_running <duration-seconds>  -> true while time remains (0 = run forever)
keep_running() {
  [ "$1" -eq 0 ] || [ $(( SECONDS - START_SECONDS )) -lt "$1" ]
}
