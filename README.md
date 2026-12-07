# Monitoring-Logging-Alerting

**Week 08 – Monitoring, Logging & Alerting** · GitHub: `Yisakor-Mirany/Monitoring-Logging-Alerting`

A Docker-based observability stack for a small Node.js/Express service. It has structured JSON logging (Pino),
Prometheus RED metrics (prom-client), a provisioned Grafana dashboard, symptom-based alerting rules, and an
Alertmanager pipeline that delivers notifications to a local webhook receiver. Everything runs locally with
Docker Desktop. It needs no cloud account, API key, email server or Slack workspace.

---

## Table of contents

1. [Project overview](#project-overview)
2. [Technology stack](#technology-stack)
3. [Repository structure](#repository-structure)
4. [Observability architecture](#observability-architecture)
5. [Structured logging architecture](#structured-logging-architecture)
6. [Metrics collection architecture](#metrics-collection-architecture)
7. [Alert notification flow](#alert-notification-flow)
8. [Prerequisites](#prerequisites)
9. [Quick start](#quick-start)
10. [Application and monitoring URLs](#application-and-monitoring-urls)
11. [Synthetic traffic generation](#synthetic-traffic-generation)
12. [Automated tests](#automated-tests)
13. [PromQL queries](#promql-queries)
14. [Alert lifecycle and troubleshooting](#alert-lifecycle-and-troubleshooting)
15. [Troubleshooting](#troubleshooting)
16. [Shutdown](#shutdown)
17. [QA summary](#qa-summary)
18. [Production considerations and alert-fatigue prevention](#production-considerations-and-alert-fatigue-prevention)
19. [AI disclosure](#ai-disclosure)

---

## Project overview

The demo service exposes a small web dashboard and a few API endpoints that behave in predictable ways:

| Endpoint | Behaviour |
|---|---|
| `GET /` | Web dashboard (buttons, status, response time, correlation ID, response body, tool links) |
| `GET /api/fast` | Returns HTTP 200 immediately |
| `GET /api/slow` | Waits 800 ms (`SLOW_DELAY_MS`), then returns HTTP 200 |
| `GET /api/error` | Intermittent HTTP 500. Fails with probability `ERROR_RATE` (default 0.3) |
| `GET /api/error?force=true` | Always returns HTTP 500, for repeatable synthetic incidents |
| `GET /api/items/:id` | Extra demo route that shows route normalisation (label is `/api/items/:id`) |
| `GET /health` | Health status (`{"status":"ok", ...}`), used by Docker health checks |
| `GET /metrics` | Prometheus exposition format |

Every request gets a correlation ID (`crypto.randomUUID()`). The ID comes back in the `X-Request-ID` header and is
written to exactly one structured JSON log line per request. Prometheus scrapes RED metrics (Rate, Errors, Duration)
every 5 s and evaluates two symptom-based alerts: **HighErrorRate** and **HighLatency**. Alertmanager forwards firing
and resolved alerts to a local webhook receiver, which records each notification as a JSON log line.

## Technology stack

| Component | Version | Purpose |
|---|---|---|
| Node.js | 22.23.5 (`node:22.23.5-alpine3.25`) | Runtime for the app and the webhook receiver |
| Express | 5.1.0 | HTTP framework |
| Pino | 9.14.0 | Structured JSON logging |
| prom-client | 15.1.3 | Prometheus metrics instrumentation |
| supertest | 7.1.4 (dev) | HTTP assertions in automated tests (`node:test` runner) |
| Prometheus | v3.5.0 (`prom/prometheus`) | Metrics scraping, storage and alert-rule evaluation |
| Alertmanager | v0.28.1 (`prom/alertmanager`) | Alert grouping, routing and notification |
| Grafana | 12.1.1 (`grafana/grafana`) | Dashboards (provisioned automatically) |
| Docker Compose | v2 (Docker Desktop) | Local orchestration |

All versions are pinned exactly (`package-lock.json`, image tags) so the build is reproducible.

## Repository structure

```text
Monitoring-Logging-Alerting/
├── docker-compose.yml              # app, alert-receiver, alertmanager, prometheus, grafana
├── .env.example                    # optional overrides (copy to .env; never commit .env)
├── .gitignore  .dockerignore  .gitattributes
├── README.md  AI_PROMPTS.md  TELEMETRY_AUDIT.md  QA_CHECKLIST.md
├── app/                            # instrumented Express application
│   ├── Dockerfile  .dockerignore  package.json  package-lock.json
│   ├── src/
│   │   ├── server.js               # process entry point, graceful shutdown
│   │   ├── app.js                  # routes + error handling (createApp factory)
│   │   ├── config.js               # validated environment configuration
│   │   ├── logger.js               # Pino logger (ISO timestamp, INFO/WARN/ERROR, redaction)
│   │   ├── metrics.js              # prom-client registry, counter, histogram, gauge
│   │   └── middleware/requestContext.js   # correlation ID, request log, RED metrics
│   ├── public/                     # dashboard UI (index.html, styles.css, main.js; no frameworks)
│   └── test/                       # node:test + supertest tests
├── alert-receiver/                 # zero-dependency Alertmanager webhook receiver
│   ├── Dockerfile  .dockerignore  package.json
│   ├── src/receiver.js  src/server.js
│   └── test/receiver.test.js
├── prometheus/
│   ├── prometheus.yml              # scrape + evaluation every 5s, Alertmanager target
│   ├── alerts.yml                  # HighErrorRate, HighLatency
│   └── tests/alerts.test.yml       # promtool unit tests for the alert rules
├── alertmanager/alertmanager.yml   # routes all alerts to the local webhook
├── grafana/
│   ├── provisioning/datasources/prometheus.yml
│   ├── provisioning/dashboards/dashboards.yml
│   └── dashboards/web-app-observability.json
├── scripts/
│   ├── bash/        normal-, error-, latency-, recovery-traffic.sh (+ common.sh)
│   └── powershell/  normal-, error-, latency-, recovery-traffic.ps1 (+ Common.ps1)
└── evidence/                       # put your own QA screenshots / log excerpts here
```

## Observability architecture

```mermaid
flowchart LR
    user["Browser / traffic scripts"] -->|"HTTP :3000"| app

    subgraph docker["Docker Compose network: observability"]
        app["app (Node.js + Express)<br/>Pino logger · prom-client"]
        metrics[("GET /metrics<br/>RED metrics")]
        stdout[["stdout: structured JSON logs<br/>(one line per request)"]]
        prom["Prometheus :9090<br/>scrape 5s · evaluate rules 5s<br/>alerts.yml"]
        am["Alertmanager :9093<br/>group · route · resolve"]
        recv["alert-receiver :8080<br/>local webhook"]
        recvlog[["stdout: alert notification<br/>JSON logs"]]
        graf["Grafana :3001<br/>provisioned datasource + dashboard"]
        dockerlogs[("Docker json-file log driver<br/>docker compose logs")]
    end

    app --> metrics
    app --> stdout --> dockerlogs
    prom -->|"pull every 5s"| metrics
    prom -->|"firing / resolved alerts"| am
    am -->|"POST /alerts (webhook)"| recv --> recvlog --> dockerlogs
    graf -->|"PromQL queries"| prom

    prod["Production (not included):<br/>Fluent Bit / Vector / OTel Collector →<br/>Loki · Elasticsearch · CloudWatch"]
    dockerlogs -. "would be shipped to" .-> prod
```

ASCII version:

```text
 Browser / scripts ──HTTP:3000──▶ ┌──────────────────────────┐
                                  │ app (Express)            │──stdout JSON logs──▶ Docker json-file driver
                                  │  Pino · prom-client      │                       (docker compose logs)
                                  │  GET /metrics            │                              ┆ production: ship to
                                  └─────────▲────────────────┘                              ┆ Loki/ELK/CloudWatch
                                            │ scrape every 5s
                                  ┌─────────┴────────────────┐   PromQL   ┌──────────────┐
                                  │ Prometheus :9090         │◀───────────│ Grafana :3001│
                                  │ rules every 5s alerts.yml│            └──────────────┘
                                  └─────────┬────────────────┘
                                            │ firing / resolved
                                  ┌─────────▼────────────────┐  webhook   ┌──────────────────────┐
                                  │ Alertmanager :9093       │───POST────▶│ alert-receiver :5001 │──stdout JSON logs
                                  └──────────────────────────┘            └──────────────────────┘
```

> **Docker stdout logging vs. a centralized log aggregator.** In this project, logs go only to container **stdout**.
> Docker's `json-file` driver stores them (rotated at 10 MB × 3 files), and you read them with
> `docker compose logs`. That is fine for a single machine. It is **not** a log aggregation system: there is no
> cross-host search, no long-term retention, no indexing and no access control. In production, an agent such as
> Fluent Bit, Vector or the OpenTelemetry Collector would ship the same JSON lines to a central store such as
> Grafana Loki, Elasticsearch/OpenSearch or a cloud provider's log service. The application code would not change,
> because it already writes machine-parseable JSON to stdout, as the twelve-factor app approach recommends.

## Structured logging architecture

* **Logger:** `app/src/logger.js` creates a Pino logger that writes one JSON object per line to stdout.
  Levels are shown as `INFO`, `WARN` and `ERROR` (plus `DEBUG`). `timestamp` is ISO-8601 UTC, and every line carries `service`.
* **Middleware:** `app/src/middleware/requestContext.js` runs first for every request. It:
  1. generates `correlationId = crypto.randomUUID()` and sets the `X-Request-ID` response header;
  2. attaches `req.log`, a child logger that stamps the `correlationId` on any line logged during the request;
  3. listens for both `finish` (response sent) and `close` (socket closed or client aborted), guarded so it runs once;
  4. writes **exactly one** completion line with `timestamp, level, method, path, route, status_code, correlationId, duration_ms`.
* **Levels:** 2xx/3xx → `INFO`; 4xx and client-aborted requests (`status_code: 499`) → `WARN`; 5xx → `ERROR`.
* **Errors:** the Express error handler stores the thrown error on `res.locals.error`. The completion line then
  logs it at `ERROR` with `err.type`, `err.message`, `err.code` and the full `err.stack`. `Error.stackTraceLimit` is
  raised to 50 so V8 does not cut traces at its default 10 frames. Clients receive only
  `{"error":"Internal Server Error","correlationId":"..."}`; stack traces never leave the server.
* **Privacy:** request bodies, headers, cookies and query strings are never logged. `path` is logged without the
  query string and is capped at 256 characters. A Pino `redact` list censors `password`, `authorization`, `cookie`
  and `body` keys as a safety net. The code contains no `console.log`.
* **Monitoring noise:** `/metrics` scrapes and `/health` probes are logged at `DEBUG`, so the default `INFO` output
  shows only application traffic. Set `LOG_LEVEL=debug` to see them.

Example lines (format shown; values differ on each run):

```json
{"level":"INFO","timestamp":"2026-01-01T12:00:00.000Z","service":"web-app","correlationId":"6f1c...","method":"GET","path":"/api/fast","route":"/api/fast","status_code":200,"duration_ms":0.79,"message":"request completed"}
{"level":"ERROR","timestamp":"2026-01-01T12:00:01.000Z","service":"web-app","correlationId":"9a2b...","method":"GET","path":"/api/error","route":"/api/error","status_code":500,"duration_ms":0.8,"err":{"type":"Error","message":"Synthetic failure forced by ?force=true","stack":"Error: Synthetic failure forced by ?force=true\n    at /app/src/app.js:76:21\n    ...","code":"SYNTHETIC_FORCED_FAILURE"},"message":"request failed: Synthetic failure forced by ?force=true"}
```

Useful log commands:

```bash
docker compose logs -f app
```

```bash
docker compose logs app --no-log-prefix | grep '"level":"ERROR"'
```

```bash
docker compose logs app --no-log-prefix | grep '<paste-a-correlation-id>'
```

PowerShell equivalent of the `grep` filter:

```powershell
docker compose logs app --no-log-prefix | Select-String '"level":"ERROR"'
```

## Metrics collection architecture

`app/src/metrics.js` creates a dedicated prom-client registry with:

| Metric | Type | Labels | Notes |
|---|---|---|---|
| `http_requests_total` | Counter | `method`, `route`, `status_code` | one increment per completed request |
| `http_request_duration_seconds` | Histogram | `method`, `route`, `status_code` | buckets `0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5` s |
| `http_active_requests` | Gauge | `method` | +1 when a request starts, −1 exactly once when it finishes, fails or is aborted |
| `process_*`, `nodejs_*` | various | none | default runtime metrics (CPU, memory, event-loop lag, GC) |

**Cardinality controls**

* `route` is the Express route **template**, such as `/api/items/:id`, never the raw URL. Static UI assets collapse to
  `/static/*`. Anything that matches no route (404s, scanners) collapses to `unmatched`.
* `method` is restricted to the standard verbs; anything else becomes `OTHER`.
* `status_code` comes from a bounded set (real HTTP codes, plus `499` for client-closed requests).
* Correlation IDs, user IDs, emails, timestamps, query strings and raw paths are **never** label values. An
  automated test sends 100 unique URLs and checks that they collapse into at most 5 series.
* `/metrics` and `/health` are excluded from the RED metrics, so scrapes and probes do not distort the user-facing
  request rate, error rate or latency.

**Gauge safety:** the decrement happens in the same once-only completion handler as the log line. It runs on
`finish` or `close`, whichever comes first, so failed requests and aborted connections also bring the gauge back
to 0. Tests cover both cases.

## Alert notification flow

```mermaid
sequenceDiagram
    participant App as app /metrics
    participant P as Prometheus
    participant AM as Alertmanager
    participant R as alert-receiver
    loop every 5s
        P->>App: scrape metrics
        P->>P: evaluate alerts.yml
    end
    Note over P: condition true → PENDING
    Note over P: true for 30s → FIRING
    P->>AM: POST firing alert
    AM->>AM: group_by alertname,severity · wait group_wait 10s
    AM->>R: POST /alerts (status=firing)
    R->>R: log {"level":"WARN","event":"alert_notification",...}
    Note over P: condition false → INACTIVE (resolved)
    P->>AM: resolved alert
    AM->>R: POST /alerts (status=resolved) (send_resolved: true)
    R->>R: log {"level":"INFO","event":"alert_notification",...}
```

## Prerequisites

* **Docker Desktop** (Windows, macOS) or Docker Engine with the Compose v2 plugin (Linux). About 2 GB of free RAM.
* Free host ports: **3000, 3001, 9090, 9093, 5001** (change them in `.env` if needed).
* For the traffic scripts: **Bash + curl** (macOS, Linux, WSL or Git Bash) or **PowerShell 5.1/7+** (Windows).
* Optional, for running the automated tests on the host: **Node.js 22+**. Tests can also run inside Docker (see below).
* Internet access the first time only, to pull images and npm packages. After that the stack runs offline.

## Quick start

```bash
git clone https://github.com/Yisakor-Mirany/Monitoring-Logging-Alerting.git
```

```bash
cd Monitoring-Logging-Alerting
```

Optionally create a `.env` to override ports or the Grafana admin password. Every setting has a default, so this step can be skipped:

```bash
cp .env.example .env
```

Build and start the whole stack:

```bash
docker compose up -d --build
```

Check that all five containers report `(healthy)` (this takes about 30–60 s on first start):

```bash
docker compose ps
```

Then open <http://localhost:3000> and click the buttons.

## Application and monitoring URLs

| Service | URL | Notes |
|---|---|---|
| Web dashboard | <http://localhost:3000> | Test buttons + links |
| Metrics | <http://localhost:3000/metrics> | Prometheus text format |
| Health | <http://localhost:3000/health> | JSON health status |
| Prometheus | <http://localhost:9090> | **Alerts:** <http://localhost:9090/alerts> · **Targets:** <http://localhost:9090/targets> |
| Grafana | <http://localhost:3001> | Opens the **Web App – RED Overview** dashboard as the home page. Anonymous read-only viewing is enabled. Admin login: `admin` / `GRAFANA_ADMIN_PASSWORD` (default `admin`; set your own in `.env`) |
| Alertmanager | <http://localhost:9093> | Active alerts, grouping, silences |
| Alert receiver | <http://localhost:5001/alerts> | JSON list of the last 100 notifications received (read-only) |

All ports are bound to `127.0.0.1`, so they are reachable only from your own machine.

## Synthetic traffic generation

Run each scenario **on its own** and let alerts return to INACTIVE before starting the next one (about 90 s).
Traffic left in a 1-minute window from one scenario can otherwise affect the next.

| Scenario | Bash (macOS/Linux/WSL/Git Bash) | PowerShell (Windows) | Default duration | Expected outcome |
|---|---|---|---|---|
| Normal | `./scripts/bash/normal-traffic.sh` | `.\scripts\powershell\normal-traffic.ps1` | until Ctrl+C | ~5 req/s, ~1.5% errors, p95 < 50 ms → **no alerts** |
| Errors | `./scripts/bash/error-traffic.sh` | `.\scripts\powershell\error-traffic.ps1` | 180 s | ~8–10 req/s of HTTP 500 → **HighErrorRate** fires |
| Latency | `./scripts/bash/latency-traffic.sh` | `.\scripts\powershell\latency-traffic.ps1` | 180 s | 8 parallel workers on `/api/slow` (~10 req/s) → **HighLatency** fires |
| Recovery | `./scripts/bash/recovery-traffic.sh` | `.\scripts\powershell\recovery-traffic.ps1` | 120 s | fast 200s only → alerts resolve |

Options:

* Bash: pass the duration in seconds as the first argument, for example `./scripts/bash/error-traffic.sh 120`. Set
  `BASE_URL` to target another host and `WORKERS` to change latency-script concurrency.
* PowerShell: `-DurationSeconds 120`, `-BaseUrl http://localhost:3000`, `-Concurrency 8` (latency only).
* If PowerShell blocks scripts, run them with a one-off bypass that does not change system policy:

  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\powershell\error-traffic.ps1
  ```

* If Bash reports `Permission denied`, make the scripts executable:

  ```bash
  chmod +x scripts/bash/*.sh
  ```

**Stopping a script safely:** press **Ctrl+C**. The Bash scripts trap `INT`/`TERM`, stop all background workers,
print a status-code summary and delete their temporary file. The PowerShell scripts run their cleanup in a
`finally` block: summary, then dispose the HTTP client. The latency script stops when the current batch finishes,
which takes at most about 1 s. The scripts only send HTTP GET requests, so stopping them never leaves the
application in a bad state.

Suggested demo sequence:

1. Run the error script for 180 s → `HighErrorRate` goes PENDING after about 10–20 s, FIRING about 30 s later,
   and the webhook receiver logs a notification.
2. Run the recovery script → about 60–90 s after the error script stops, the alert returns to INACTIVE and a
   `resolved` notification is logged.
3. Wait until both alerts are INACTIVE.
4. Repeat steps 1–3 with the latency script.

## Automated tests

Application tests (`node:test` + supertest, 25 tests):

```bash
cd app && npm ci && npm test
```

Webhook receiver tests (no dependencies to install):

```bash
cd alert-receiver && npm test
```

Prometheus alert-rule unit tests run with `promtool` in the Prometheus image. They cover PENDING versus FIRING,
the low-traffic guard and zero traffic:

```bash
docker run --rm -v "$PWD/prometheus:/etc/prometheus" --entrypoint promtool prom/prometheus:v3.5.0 test rules /etc/prometheus/tests/alerts.test.yml
```

Configuration validation:

```bash
docker run --rm -v "$PWD/prometheus:/etc/prometheus" --entrypoint promtool prom/prometheus:v3.5.0 check config /etc/prometheus/prometheus.yml
```

```bash
docker run --rm -v "$PWD/alertmanager:/etc/alertmanager" --entrypoint amtool prom/alertmanager:v0.28.1 check-config /etc/alertmanager/alertmanager.yml
```

```bash
docker compose config --quiet
```

On Windows PowerShell, replace `"$PWD/prometheus:..."` with `"${PWD}/prometheus:..."`.

No Node.js on the host? Run the application tests in a container:

```bash
docker run --rm -v "$PWD/app:/app" -w /app node:22.23.5-alpine3.25 sh -c "npm ci && npm test"
```

What the tests cover: the fast, slow and error endpoints (forced and intermittent); correlation ID format and
uniqueness (50 requests); that every log line is valid JSON with the required fields; ERROR level with message and
stack trace for 500s; that no secrets appear in logs; `/metrics` exposure and the bucket layout; bounded label
cardinality; exclusion of monitoring endpoints; and gauge cleanup after success, after 500s and after a client
abort.

## PromQL queries

All queries assume `job="web-app"` and a 1-minute window, matching the alerts.

| Question | PromQL |
|---|---|
| Request rate (req/s) | `sum(rate(http_requests_total{job="web-app"}[1m]))` |
| Request rate by route | `sum by (route) (rate(http_requests_total{job="web-app"}[1m]))` |
| Error rate % (5xx) | `100 * sum(rate(http_requests_total{job="web-app",status_code=~"5.."}[1m])) / sum(rate(http_requests_total{job="web-app"}[1m]))` |
| Availability % (non-5xx) | `100 * (1 - (sum(rate(http_requests_total{job="web-app",status_code=~"5.."}[1m])) or vector(0)) / sum(rate(http_requests_total{job="web-app"}[1m])))` |
| p50 latency (s) | `histogram_quantile(0.50, sum by (le) (rate(http_request_duration_seconds_bucket{job="web-app"}[1m])))` |
| p95 latency (s) | `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{job="web-app"}[1m])))` |
| p99 latency (s) | `histogram_quantile(0.99, sum by (le) (rate(http_request_duration_seconds_bucket{job="web-app"}[1m])))` |
| p95 by route | `histogram_quantile(0.95, sum by (le, route) (rate(http_request_duration_seconds_bucket{job="web-app"}[1m])))` |
| Average latency (s) | `sum(rate(http_request_duration_seconds_sum{job="web-app"}[1m])) / sum(rate(http_request_duration_seconds_count{job="web-app"}[1m]))` |
| Active requests | `sum(http_active_requests{job="web-app"})` |
| Status code distribution | `sum by (status_code) (rate(http_requests_total{job="web-app"}[1m]))` |
| Target up / down | `up{job="web-app"}` |
| Alert states | `ALERTS` or `ALERTS{alertstate="firing"}` |
| Series count per metric (cardinality check) | `count by (__name__) ({__name__=~"http_.*", job="web-app"})` |
| Distinct route label values | `count(count by (route) (http_requests_total{job="web-app"}))` |

Note: `histogram_quantile` interpolates linearly inside a bucket. A constant 800 ms latency falls in the (0.5 s, 1 s]
bucket, so p95 is reported as about 975 ms. That is an estimate, and its precision depends on the bucket layout.

## Alert lifecycle and troubleshooting

Both rules live in `prometheus/alerts.yml` and are symptom-based: they measure what users experience, not causes
such as CPU usage.

| Alert | Condition (1-minute window) | Traffic guard | `for` | Severity |
|---|---|---|---|---|
| **HighErrorRate** | 5xx ÷ all requests > 5% | total > 0.5 req/s | 30 s | `critical` |
| **HighLatency** | p95 of `http_request_duration_seconds` > 0.5 s | total > 0.5 req/s | 30 s | `warning` |

**Zero-traffic safety:** with no traffic the error ratio is `0/0 = NaN`, and NaN comparisons are false, so no
alert fires. If no 5xx series exist yet, the numerator is empty and the expression returns nothing. The `and`
traffic guard also requires real volume, so a single failed request at 3 a.m. cannot page anyone. `histogram_quantile`
returns NaN when there are no observations. The promtool tests in `prometheus/tests/alerts.test.yml` cover these
cases.

**States in the Prometheus UI (<http://localhost:9090/alerts>):**

1. **INACTIVE**: the expression returns no result. This is normal.
2. **PENDING**: the expression is true, but has not yet been true continuously for `for: 30s`. No notification is
   sent yet. If the condition clears now, the alert goes back to INACTIVE without notifying anyone, which filters
   out short spikes.
3. **FIRING**: the condition has held for 30 s. Prometheus sends the alert to Alertmanager. Alertmanager waits
   `group_wait: 10s` to batch related alerts, then POSTs to the webhook. `docker compose logs alert-receiver`
   shows a `WARN` line with `"event":"alert_notification","alert_status":"firing"`.
4. **Resolved**: after the bad traffic stops, the 1-minute window empties and the alert returns to INACTIVE.
   Because `send_resolved: true` is set, Alertmanager sends a `resolved` notification (logged at `INFO`). It may
   arrive up to `group_interval` (30 s) later.

Expected timing with the provided scripts: PENDING about 10–20 s after traffic starts, FIRING about 30 s later, and
the webhook notification within about 10–40 s of FIRING. After the traffic stops, INACTIVE follows in about
60–70 s and the resolved notification arrives within about 30 s after that.

**Runbook when an alert fires** (also included in each alert's `troubleshooting` annotation):

* *HighErrorRate*: (1) In Grafana, check the 5xx % and status-code panels to find the failing route.
  (2) Run `docker compose logs app --no-log-prefix | grep '"level":"ERROR"'` and read `err.message` and `err.stack`.
  (3) Take a `correlationId` from an ERROR line (or from the `X-Request-ID` header a user reports) and search the
  logs for it to get the full request context. (4) Check recent changes, such as `ERROR_RATE` or a deployment.
  (5) Mitigate, then confirm the ratio drops below 5%.
* *HighLatency*: (1) Compare p50, p95 and p99, and break p95 down by route. (2) Check active requests (queueing) and
  `nodejs_eventloop_lag_seconds` / `process_cpu_seconds_total`. (3) Look at `duration_ms` in the logs for the slow
  route. (4) Check downstream dependencies, then scale out or shed load.

> **Classroom tuning notice.** The 5 s scrape and evaluation intervals, 1-minute windows, `for: 30s` and the
> 0.5 req/s traffic guard are deliberately aggressive so the full lifecycle fits in a few minutes of a lecture.
> They would cause noisy, flapping alerts in production. See
> [Production considerations](#production-considerations-and-alert-fatigue-prevention).

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `docker compose up` fails with "port is already allocated" | Another program is using 3000/3001/9090/9093/5001. Change `APP_PORT`, `GRAFANA_PORT` and so on in `.env`, then run `docker compose up -d`. |
| A container stays `(health: starting)` or `unhealthy` | Run `docker compose ps` and `docker compose logs <service>`. Prometheus waits for `app` and `alertmanager` to be healthy, and Grafana waits for Prometheus. |
| Prometheus target `web-app` is DOWN | Check `docker compose logs app`. The target uses the Compose service name `app:3000`; `localhost` would not work inside the Prometheus container. Look at <http://localhost:9090/targets> for the scrape error. |
| Alert never leaves INACTIVE | Check that traffic is really running (script summary, Grafana req/s > 0.5). Allow at least 1 minute plus 30 s. Query the alert expression directly in the Prometheus *Graph* tab. |
| Alert is PENDING but never FIRING | The condition must hold continuously for 30 s. Intermittent traffic (for example only clicking the UI) resets it. Use the scripts. |
| No webhook notification | Check Alertmanager at <http://localhost:9093> (is the alert listed?), `docker compose logs alertmanager` and `docker compose logs alert-receiver`. Remember `group_wait` (10 s). |
| An unexpected alert fires during another test | The 1-minute window still contains traffic from the previous scenario. Wait for all alerts to be INACTIVE between scenarios. |
| Grafana shows "No data" | Set the time range to *Last 15 minutes*, generate some traffic, and check *Connections → Data sources → Prometheus → Test*. |
| Grafana panels show `No traffic` | Expected when there have been no requests in the last minute. Ratios are undefined with zero traffic. |
| Grafana admin password from `.env` is not accepted | Grafana stores the password in its volume the first time it starts. Reset it with `docker compose down -v` (this deletes all monitoring data) or change it in the Grafana UI. |
| `$'\r': command not found` when running a Bash script on Windows | The file was checked out with CRLF line endings. `.gitattributes` prevents this for fresh clones. Otherwise run `git config core.autocrlf input` and re-clone, or use WSL. |
| PowerShell: "running scripts is disabled on this system" | Use `powershell -ExecutionPolicy Bypass -File <script>` as shown above. |
| Application code changes are not visible | Rebuild with `docker compose up -d --build app`. |

## Shutdown

Stop the containers and keep the Prometheus, Grafana and Alertmanager data volumes:

```bash
docker compose down
```

Stop the containers and delete all monitoring data (clean slate):

```bash
docker compose down -v
```

Remove the locally built images as well:

```bash
docker compose down -v --rmi local
```

The app handles `SIGTERM`: it stops accepting connections, lets in-flight requests finish (10 s hard limit) and
logs `server stopped`.

## QA summary

This section separates what was **actually executed** from what was **only reviewed statically**. The student's own
results belong in [`QA_CHECKLIST.md`](QA_CHECKLIST.md), where every test is marked **NOT TESTED** until the
student runs it. The AI-run checks below are not a substitute for that verification.

### Executed by the AI assistant while generating the project (Linux container, Docker Engine 29.9.3)

| Check | Result observed |
|---|---|
| `npm test` in `app/` (25 tests) | 25 passed, 0 failed |
| `npm test` in `alert-receiver/` (4 tests) | 4 passed, 0 failed |
| `promtool check config`, `promtool check rules` | SUCCESS |
| `promtool test rules prometheus/tests/alerts.test.yml` (6 scenarios) | SUCCESS |
| `amtool check-config alertmanager/alertmanager.yml` | SUCCESS |
| `docker compose config --quiet` | valid |
| Full stack start | all 5 containers reported `healthy` |
| Prometheus targets `web-app`, `prometheus`, `alertmanager` | all `up` |
| Grafana provisioning | Prometheus datasource health check OK. Dashboard `web-app-observability` present. Every dashboard query returned `status: success` from Prometheus. Rendered dashboard inspected in a headless browser. |
| `error-traffic.sh 90` then `recovery-traffic.sh` | HighErrorRate: inactive → pending (~15 s) → firing (~45 s) → inactive (~65 s after error traffic stopped). Webhook logged one `firing` and one `resolved` notification. |
| `latency-traffic.sh 90` then `recovery-traffic.sh` | HighLatency: inactive → pending (≤15 s) → firing (~45 s) → inactive after recovery. p95 ≈ 0.975 s while firing. Active requests went back to 0. Webhook logged `firing` and `resolved`. |
| Bash script Ctrl+C handling | SIGINT stopped the script, printed the summary and removed the temp file |
| `docker compose down` then `up -d` | Prometheus history from before the restart was still queryable (named volume persisted) |
| `docker compose stop app` | App logged `shutdown signal received` then `server stopped` (graceful SIGTERM handling) |

Observations from those runs:

* A short latency smoke test run just before the error-traffic test made **HighLatency** fire briefly, because slow
  requests were still in its 1-minute window. That is correct behaviour, but it shows why each scenario should run
  on its own.
* This sandbox needed a proxy-aware copy of `app/Dockerfile` to download npm packages during the build (a
  limitation of the AI's network environment). The committed Dockerfile does not include this workaround and was
  not built unmodified there. It needs to be built on Docker Desktop.

### Reviewed statically only (not executed by the AI)

* All **PowerShell scripts** (`scripts/powershell/*.ps1`). PowerShell was not available in the AI's environment.
* **Docker Desktop on Windows/macOS**, including `localhost` port publishing and the build of the unmodified Dockerfiles.
* The *"No Node.js on the host"* test command (`docker run ... node:22.23.5-alpine3.25 sh -c "npm ci && npm test"`).
* **Browser DevTools** verification of status codes and the `X-Request-ID` header (QA-12).
* Behaviour on Apple Silicon (all images used publish arm64 variants).

## Production considerations and alert-fatigue prevention

**Alerting**

* Alert on **SLOs with multi-window, multi-burn-rate** rules (for example a 2% budget burn in 1 h *and* 5 m)
  instead of fixed 1-minute thresholds. Use longer `for` durations (5–15 m) and set traffic guards from real
  traffic volumes.
* Keep alerts **symptom-based and actionable**: every page needs an owner, a runbook link and a clear user impact.
  Cause-based signals (CPU, memory) belong on dashboards or in low-urgency tickets.
* Route by **severity**: `critical` goes to on-call paging, `warning` goes to a chat channel or ticket. Use
  Alertmanager **grouping**, **inhibition** (for example, a `critical` HighErrorRate suppresses `warning` alerts for
  the same service; it is left out here on purpose so both demo alerts can be checked independently),
  **silences** during maintenance, and sensible `repeat_interval` values (4–12 h).
* Review alerts regularly. Delete or retune any alert that fires without anyone needing to act, and track
  pages per on-call shift.
* Run Alertmanager in an HA cluster and monitor the pipeline itself, for example with a "Watchdog" alert that
  always fires.

**Logging**

* Ship stdout JSON to a central aggregator (Loki, ELK/OpenSearch, a cloud log service) with retention policies,
  access control and alerting on log patterns where useful.
* Accept an inbound `X-Request-ID` / W3C `traceparent` from a trusted edge (after validation) so correlation spans
  services, and adopt **OpenTelemetry tracing** to link logs, metrics and traces.
* Keep PII out of logs (review redaction lists), sample or rate-limit noisy logs, and do not log at DEBUG in production.

**Metrics**

* Use `sample_limit` and `label_limit` on scrape jobs and review series counts to catch cardinality explosions
  early. Use recording rules for expensive dashboard queries.
* Use a scrape interval of 15–30 s, long-term storage (remote_write to Thanos, Mimir or a managed service),
  and native histograms where supported.

**Security and operations**

* Put authentication and TLS in front of Prometheus, Alertmanager and Grafana. Disable anonymous Grafana access.
  Keep secrets in a secret manager, not `.env` files.
* Keep the hardening used here: non-root containers, read-only root filesystem, `cap_drop: ALL`,
  `no-new-privileges`, pinned image versions. Add image scanning, resource limits and `/metrics` exposed only on
  an internal network.

## AI disclosure

This project's initial draft was generated with the help of an AI assistant (**Claude**, by Anthropic), using the
prompt recorded in [`AI_PROMPTS.md`](AI_PROMPTS.md). The AI wrote the application code, configuration, scripts,
tests and documentation, and ran the checks listed under
[QA summary](#qa-summary).

The student is responsible for auditing, running, correcting and verifying the project on their own machine and
for recording real results in [`QA_CHECKLIST.md`](QA_CHECKLIST.md) and [`TELEMETRY_AUDIT.md`](TELEMETRY_AUDIT.md).
Those files start with every student-verification field marked pending or **NOT TESTED**. No test results,
screenshots or audit findings have been invented on the student's behalf.
