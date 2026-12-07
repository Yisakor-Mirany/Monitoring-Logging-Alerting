# QA Checklist

Manual and semi-automated test cases for the observability stack.

* Every test starts as **NOT TESTED**. Change the status only after **you** run the test.
* Status values: `NOT TESTED` · `PASS` · `FAIL` · `BLOCKED` (explain why).
* **Actual result** must describe what you observed, not what was expected.
* Save evidence (screenshots, log excerpts, command output) in `evidence/` and reference the file name.
* The checks the AI ran while generating the project are listed separately in `README.md` → *QA summary*.
  They do not count as results for this checklist.

**Tester:** _pending_ · **Date:** _pending_ · **OS / Docker Desktop version:** _pending_ · **Commit:** _pending_

**Setup before testing**

```bash
docker compose up -d --build
```

```bash
docker compose ps
```

All five services should show `(healthy)`. Run scenario tests (QA-08, QA-09, QA-13) one at a time, and wait for
all alerts to be INACTIVE before starting the next one.

## Summary

| Test ID | Title | Status |
|---|---|---|
| QA-01 | Structured logging and context verification | NOT TESTED |
| QA-02 | Unique correlation IDs | NOT TESTED |
| QA-03 | ERROR logs and stack traces | NOT TESTED |
| QA-04 | Prometheus metrics exposure | NOT TESTED |
| QA-05 | Prometheus target UP status | NOT TESTED |
| QA-06 | Low-cardinality metric labels | NOT TESTED |
| QA-07 | Histogram latency metrics | NOT TESTED |
| QA-08 | HighErrorRate alert lifecycle | NOT TESTED |
| QA-09 | HighLatency alert lifecycle | NOT TESTED |
| QA-10 | Alertmanager webhook notification delivery | NOT TESTED |
| QA-11 | Grafana dashboard health | NOT TESTED |
| QA-12 | Browser DevTools HTTP status verification | NOT TESTED |
| QA-13 | Alert recovery after synthetic traffic stops | NOT TESTED |

Automated test suites (run and record here too):

| Suite | Command | Status | Evidence |
|---|---|---|---|
| App unit/integration tests | `cd app && npm ci && npm test` | NOT TESTED | _pending_ |
| Webhook receiver tests | `cd alert-receiver && npm test` | NOT TESTED | _pending_ |
| Alert rule unit tests | `docker run --rm -v "$PWD/prometheus:/etc/prometheus" --entrypoint promtool prom/prometheus:v3.5.0 test rules /etc/prometheus/tests/alerts.test.yml` | NOT TESTED | _pending_ |

---

## QA-01 — Structured logging and context verification

| Field | Details |
|---|---|
| **Test ID** | QA-01 |
| **Test objective** | Confirm that each completed request produces one valid JSON log line with the required fields and the correct level. |
| **Execution steps** | 1. Run `docker compose logs -f app` in a terminal. 2. Open <http://localhost:3000> and click **GET /api/fast**, **GET /api/slow** and **GET /api/error?force=true**. 3. Copy the three new log lines and parse each one as JSON (`jq .` or `ConvertFrom-Json`). 4. Check the fields and levels. 5. Send `curl -H "Authorization: Bearer secret123" "http://localhost:3000/api/fast?password=x"` and search the logs for `secret123` and `password=x`. |
| **Expected result** | Each click gives exactly one line that parses as JSON and contains `timestamp` (ISO-8601), `level`, `method`, `path`, `route`, `status_code`, `correlationId`, `duration_ms`. Fast/slow are `INFO`, the forced error is `ERROR`. `duration_ms` for slow is ≥ 800. The Authorization value and query string do not appear in any log. |
| **Actual result** | _pending_ |
| **Pass/Fail status** | NOT TESTED |
| **Evidence** | _pending_ |

## QA-02 — Unique correlation IDs

| Field | Details |
|---|---|
| **Test ID** | QA-02 |
| **Test objective** | Confirm that every request gets a distinct UUID correlation ID that matches between the response header and the log. |
| **Execution steps** | 1. Click **GET /api/fast** five times in the dashboard and note the correlation IDs in the *Recent requests* table. 2. Run `curl -si http://localhost:3000/api/fast` twice and note the `X-Request-ID` header values. 3. Search for each ID: `docker compose logs app --no-log-prefix \| grep <id>`. |
| **Expected result** | All IDs are different, in UUID format (`xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx`). Each ID appears in exactly one request log line, and the header, response body and log values match. |
| **Actual result** | _pending_ |
| **Pass/Fail status** | NOT TESTED |
| **Evidence** | _pending_ |

## QA-03 — ERROR logs and stack traces

| Field | Details |
|---|---|
| **Test ID** | QA-03 |
| **Test objective** | Confirm that HTTP 500 responses produce an ERROR-level log with the error message and the complete stack trace, and that the stack is not exposed to the client. |
| **Execution steps** | 1. `curl -si "http://localhost:3000/api/error?force=true"`. 2. `docker compose logs app --no-log-prefix \| grep '"level":"ERROR"' \| tail -1`. 3. Look at `err.message`, `err.stack` and `correlationId`. 4. Compare with the response body from step 1. |
| **Expected result** | HTTP 500. The log line has `"level":"ERROR"`, `"status_code":500`, `err.message` = `Synthetic failure forced by ?force=true`, and `err.stack` beginning `Error: ...` with `at /app/src/app.js:<line>:<col>` frames. The response body contains only `error` and `correlationId` (no stack), and the correlation ID matches the log. |
| **Actual result** | _pending_ |
| **Pass/Fail status** | NOT TESTED |
| **Evidence** | _pending_ |

## QA-04 — Prometheus metrics exposure

| Field | Details |
|---|---|
| **Test ID** | QA-04 |
| **Test objective** | Confirm `/metrics` exposes the three required metrics in Prometheus format. |
| **Execution steps** | 1. Send a few requests from the dashboard. 2. Open <http://localhost:3000/metrics> (or `curl -s http://localhost:3000/metrics \| grep '^# TYPE http_'`). |
| **Expected result** | `# TYPE http_requests_total counter`, `# TYPE http_request_duration_seconds histogram` and `# TYPE http_active_requests gauge` are present, and samples such as `http_requests_total{method="GET",route="/api/fast",status_code="200"} N` appear. |
| **Actual result** | _pending_ |
| **Pass/Fail status** | NOT TESTED |
| **Evidence** | _pending_ |

## QA-05 — Prometheus target UP status

| Field | Details |
|---|---|
| **Test ID** | QA-05 |
| **Test objective** | Confirm Prometheus scrapes the application successfully through Docker networking. |
| **Execution steps** | 1. Open <http://localhost:9090/targets>. 2. Find the `web-app` job. 3. In the Query tab run `up{job="web-app"}`. 4. Optional: `docker compose stop app`, wait about 15 s, check the target again, then `docker compose start app`. |
| **Expected result** | `web-app` (endpoint `http://app:3000/metrics`) is **UP** with a recent last scrape and a 5 s interval. `up{job="web-app"}` = 1. With the app stopped the target becomes DOWN (`up` = 0) and returns to UP after restart. |
| **Actual result** | _pending_ |
| **Pass/Fail status** | NOT TESTED |
| **Evidence** | _pending_ |

## QA-06 — Low-cardinality metric labels

| Field | Details |
|---|---|
| **Test ID** | QA-06 |
| **Test objective** | Confirm dynamic URL parts, IDs and query strings do not become metric labels. |
| **Execution steps** | 1. Request about 20 unique URLs, for example `curl -s http://localhost:3000/api/items/$RANDOM`, `curl -s "http://localhost:3000/api/fast?user=$RANDOM"` and `curl -s http://localhost:3000/no-such-page-$RANDOM`. 2. In Prometheus run `count by (route) (http_requests_total{job="web-app"})` and `count by (__name__) ({__name__=~"http_.*", job="web-app"})`. 3. Search `/metrics` for the random numbers. |
| **Expected result** | Routes are limited to templates such as `/api/items/:id`, `/api/fast`, `/static/*`, `/` and `unmatched`. Random values and query strings never appear. The series count does not grow with the number of unique URLs. `/metrics` and `/health` do not appear as route values. |
| **Actual result** | _pending_ |
| **Pass/Fail status** | NOT TESTED |
| **Evidence** | _pending_ |

## QA-07 — Histogram latency metrics

| Field | Details |
|---|---|
| **Test ID** | QA-07 |
| **Test objective** | Confirm the latency histogram uses the required buckets and supports p50/p95/p99 calculations. |
| **Execution steps** | 1. `curl -s http://localhost:3000/metrics \| grep 'http_request_duration_seconds_bucket{.*route="/api/slow"'`. 2. Run `./scripts/bash/normal-traffic.sh 60` (or the PowerShell equivalent). 3. In Prometheus run the p50, p95 and p99 queries from README → *PromQL queries*. |
| **Expected result** | Bucket `le` values are `0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, +Inf`. Slow requests count in `le="1"` but not `le="0.5"`. p50/p95/p99 queries return numeric values in seconds (normal traffic: p95 well under 0.5 s). |
| **Actual result** | _pending_ |
| **Pass/Fail status** | NOT TESTED |
| **Evidence** | _pending_ |

## QA-08 — HighErrorRate alert lifecycle

| Field | Details |
|---|---|
| **Test ID** | QA-08 |
| **Test objective** | Confirm HighErrorRate moves from INACTIVE to PENDING to FIRING under sustained 5xx traffic. |
| **Execution steps** | 1. Open <http://localhost:9090/alerts> and confirm both alerts are INACTIVE. 2. Start `./scripts/bash/error-traffic.sh` or `.\scripts\powershell\error-traffic.ps1`, and note the start time. 3. Refresh the alerts page every few seconds, noting the time of PENDING and of FIRING. 4. Take a screenshot of each state. 5. Expand the alert to read its labels and annotations. |
| **Expected result** | INACTIVE before traffic. PENDING about 10–20 s after the start. FIRING about 30 s after PENDING. `severity="critical"`. Summary, description and troubleshooting annotations are shown. Grafana 5xx % is far above 5%. |
| **Actual result** | _pending_ (record the observed PENDING and FIRING times) |
| **Pass/Fail status** | NOT TESTED |
| **Evidence** | _pending_ |

## QA-09 — HighLatency alert lifecycle

| Field | Details |
|---|---|
| **Test ID** | QA-09 |
| **Test objective** | Confirm HighLatency moves from INACTIVE to PENDING to FIRING under sustained slow traffic. |
| **Execution steps** | 1. Confirm both alerts are INACTIVE. 2. Start `./scripts/bash/latency-traffic.sh` or `.\scripts\powershell\latency-traffic.ps1`. 3. Watch <http://localhost:9090/alerts> and record when PENDING and FIRING happen. 4. Check the Grafana p95 panel and the Active requests panel. |
| **Expected result** | PENDING about 10–20 s after the start, FIRING about 30 s later, `severity="warning"`. Grafana p95 ≈ 0.9–1 s (bucket interpolation). Active requests ≈ 8 while the script runs. |
| **Actual result** | _pending_ |
| **Pass/Fail status** | NOT TESTED |
| **Evidence** | _pending_ |

## QA-10 — Alertmanager webhook notification delivery

| Field | Details |
|---|---|
| **Test ID** | QA-10 |
| **Test objective** | Confirm firing (and resolved) alerts are delivered by Alertmanager to the local webhook and recorded as structured JSON logs. |
| **Execution steps** | 1. While QA-08 or QA-09 is FIRING, open <http://localhost:9093> and confirm the alert is listed. 2. Run `docker compose logs alert-receiver --no-log-prefix \| grep alert_notification`. 3. Open <http://localhost:5001/alerts>. |
| **Expected result** | Within about 10–40 s of FIRING, a JSON line with `"level":"WARN"`, `"event":"alert_notification"`, `"alert_status":"firing"`, the right `alertname`, `severity` and `summary`. After recovery (QA-13), an `"alert_status":"resolved"` line at `INFO`. The `/alerts` endpoint lists the same notifications. No external credentials are needed. |
| **Actual result** | _pending_ |
| **Pass/Fail status** | NOT TESTED |
| **Evidence** | _pending_ |

## QA-11 — Grafana dashboard health

| Field | Details |
|---|---|
| **Test ID** | QA-11 |
| **Test objective** | Confirm the Prometheus datasource and the dashboard are provisioned automatically and show correct data. |
| **Execution steps** | 1. After a fresh `docker compose up -d --build`, open <http://localhost:3001> with no manual setup. 2. Confirm **Web App – RED Overview** opens (home dashboard, folder *Observability Demo*). 3. Check the refresh is set to 5 s. 4. Run normal traffic and check every panel: requests/s, 5xx %, p50, p95, p99, active requests, status-code distribution, availability. 5. Log in as admin and check *Connections → Data sources → Prometheus → Save & test*. |
| **Expected result** | The dashboard loads automatically with no panel errors. Units are correct (req/s, %, ms/s). Values change every 5 s. The availability stat shows **UP**. The datasource test succeeds. |
| **Actual result** | _pending_ |
| **Pass/Fail status** | NOT TESTED |
| **Evidence** | _pending_ |

## QA-12 — Browser DevTools HTTP status verification

| Field | Details |
|---|---|
| **Test ID** | QA-12 |
| **Test objective** | Confirm in the browser's DevTools that the status codes and `X-Request-ID` header shown in the UI match the real HTTP responses. |
| **Execution steps** | 1. Open <http://localhost:3000>, press F12 and open the **Network** tab. 2. Click **GET /api/fast**, **GET /api/slow**, **GET /api/error?force=true** and **GET /health**. 3. For each request, compare *Status*, *Time* and the `X-Request-ID` response header with the values shown on the page. |
| **Expected result** | Status codes are 200, 200 (≈800 ms), 500 and 200. The `X-Request-ID` header in DevTools matches the correlation ID shown in the UI for each request. The 500 response body has no stack trace. |
| **Actual result** | _pending_ |
| **Pass/Fail status** | NOT TESTED |
| **Evidence** | _pending_ |

## QA-13 — Alert recovery after synthetic traffic stops

| Field | Details |
|---|---|
| **Test ID** | QA-13 |
| **Test objective** | Confirm alerts resolve after the incident traffic stops, and that a resolved notification is sent. |
| **Execution steps** | 1. With HighErrorRate (or HighLatency) FIRING, stop the traffic script with Ctrl+C and note the time. 2. Start `./scripts/bash/recovery-traffic.sh` or `.\scripts\powershell\recovery-traffic.ps1`. 3. Watch <http://localhost:9090/alerts> until the alert is INACTIVE and note the time. 4. Check the receiver logs for the `resolved` notification. 5. Check Grafana: error % or p95 returns to normal and active requests return to 0. |
| **Expected result** | The script stops cleanly and prints a summary. The alert returns to INACTIVE about 60–70 s after the bad traffic stops. A `resolved` notification is logged within about 30 s after that. Dashboard values return to normal. |
| **Actual result** | _pending_ |
| **Pass/Fail status** | NOT TESTED |
| **Evidence** | _pending_ |
