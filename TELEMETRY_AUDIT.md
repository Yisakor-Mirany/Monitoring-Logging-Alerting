# Telemetry Audit

Audit of the logging, metrics, alerting and container-security design of this project.

**How to use this file**

* **Initial AI implementation** describes what the AI-generated draft does and where. It is a starting point to
  check, not proof that it works.
* **Identified issue**, **Manual correction**, **Verification evidence** and **Final status** are for the
  **student** to fill in after reviewing the code and running the tests. They are left *pending* on purpose.
* Record only issues you actually find. If an area has no issue after review, write "No issue found" and still
  add verification evidence (command output, log excerpt, screenshot in `evidence/`).
* Final status values: `PENDING` → `VERIFIED` (no change needed) / `CORRECTED & VERIFIED` / `OPEN`.

Audited by: _pending_ · Date: _pending_ · Commit: _pending_

---

## Summary

| # | Area | Final status |
|---|---|---|
| A1 | Structured JSON logging | PENDING |
| A2 | Correlation ID propagation | PENDING |
| A3 | Error stack traces | PENDING |
| A4 | High-cardinality metric risks | PENDING |
| A5 | Route normalisation | PENDING |
| A6 | Histogram buckets | PENDING |
| A7 | Gauge cleanup | PENDING |
| A8 | Symptom-based alerting | PENDING |
| A9 | Minimum traffic thresholds | PENDING |
| A10 | Alert-fatigue prevention | PENDING |
| A11 | Container security | PENDING |

---

## A1. Structured JSON logging

**Audit checklist**

- [ ] Every completed request produces exactly one log line.
- [ ] Each line is valid JSON (parse it, for example with `jq` or `ConvertFrom-Json`).
- [ ] Fields present: `timestamp`, `level`, `method`, `path`, `route`, `status_code`, `correlationId`, `duration_ms`.
- [ ] Levels are `INFO` (2xx/3xx), `WARN` (4xx and aborted requests), `ERROR` (5xx).
- [ ] No `console.log` anywhere in the application source.
- [ ] No passwords, `Authorization` headers, cookies, request bodies or query strings in logs.

**Initial AI implementation**
`app/src/logger.js` configures Pino with `messageKey: "message"`, an ISO-8601 `timestamp`, upper-case level
labels, `base: { service }` and a `redact` list (`password`, `authorization`, `cookie`, `body`).
`app/src/middleware/requestContext.js` writes one completion line per request from a once-only handler attached
to both `finish` and `close`. It logs `path` without the query string, truncated to 256 characters. Headers and
bodies are never passed to the logger. `/metrics` and `/health` are logged at `DEBUG`. Covered by tests in
`app/test/logging.test.js`.

| Field | Student entry |
|---|---|
| Identified issue | _pending_ |
| Manual correction | _pending_ |
| Verification evidence | _pending_ |
| Final status | PENDING |

---

## A2. Correlation ID propagation

**Audit checklist**

- [ ] A new ID is generated for every request with `crypto.randomUUID()` (UUID v4 format).
- [ ] The ID is returned in the `X-Request-ID` response header.
- [ ] The same ID appears in the request's log line and in the JSON body of API and error responses.
- [ ] IDs are unique across many requests.
- [ ] Any log written during the request through `req.log` carries the same `correlationId`.

**Initial AI implementation**
`requestContext.js` generates the ID, sets `X-Request-ID`, stores it on `req.correlationId` and creates
`req.log = logger.child({ correlationId })`. The API and error responses include `correlationId`. The dashboard
reads the header and displays it. Inbound `X-Request-ID` headers are deliberately **not** trusted. Every request
gets a fresh ID. Accepting a validated upstream ID or a W3C `traceparent` is listed as a production consideration.
Covered by the uniqueness test (50 concurrent requests) and the header/log equality test.

| Field | Student entry |
|---|---|
| Identified issue | _pending_ |
| Manual correction | _pending_ |
| Verification evidence | _pending_ |
| Final status | PENDING |

---

## A3. Error stack traces

**Audit checklist**

- [ ] `GET /api/error?force=true` produces an `ERROR` line with `err.message` and the full `err.stack`.
- [ ] The stack trace includes the source file and line (`/app/src/app.js:<line>:<col>`).
- [ ] Stack traces are **not** returned to the client (the body is only `error` + `correlationId`).
- [ ] Traces are not cut off at V8's default 10 frames.

**Initial AI implementation**
The route throws an `Error` with a `code`. The Express 5 error handler stores it on `res.locals.error` and returns
a generic 500 body. The completion log line serialises it with `pino.stdSerializers.err` (`type`, `message`,
`stack`, `code`). `app/src/server.js` sets `Error.stackTraceLimit = 50`. The AI added this during its own
pre-delivery review, after noticing that container logs showed only 10 frames. Covered by
`HTTP 500 produces an ERROR log with the error message and full stack trace`.

| Field | Student entry |
|---|---|
| Identified issue | _pending_ |
| Manual correction | _pending_ |
| Verification evidence | _pending_ |
| Final status | PENDING |

---

## A4. High-cardinality metric risks

**Audit checklist**

- [ ] Metric labels are limited to `method`, `route`, `status_code` (and `le` for histogram buckets).
- [ ] No correlation IDs, user IDs, emails, timestamps, query strings or raw URLs appear as label values.
- [ ] Random URLs (for example `/random/<uuid>`) do not create new series.
- [ ] Unknown HTTP methods collapse into `OTHER`.
- [ ] Series count stays small after traffic, for example `count by (__name__) ({__name__=~"http_.*"})`.

**Initial AI implementation**
`app/src/metrics.js` defines the label names. `normaliseMethod()` maps non-standard verbs to `OTHER`.
`resolveRouteLabel()` in `requestContext.js` uses only route templates, `/static/*` or `unmatched`. The
`status_code` values are real HTTP codes plus `499`. The test `metric labels stay bounded` sends 100 unique URLs
with IDs, emails and query strings, then checks that none appear in `/metrics` and that at most 5 counter series
exist. Point to review: `status_code` uses exact codes rather than classes (`2xx`/`5xx`). This is bounded in this
app but could be reconsidered for services that return many distinct codes.

| Field | Student entry |
|---|---|
| Identified issue | _pending_ |
| Manual correction | _pending_ |
| Verification evidence | _pending_ |
| Final status | PENDING |

---

## A5. Route normalisation

**Audit checklist**

- [ ] `GET /api/items/123` and `GET /api/items/abc` are both labelled `route="/api/items/:id"`.
- [ ] 404s are labelled `route="unmatched"`.
- [ ] Static assets are labelled `/static/*`. A missing static file is `unmatched`.
- [ ] The query string never changes the route label (`/api/fast?x=1` → `/api/fast`).

**Initial AI implementation**
`resolveRouteLabel(req, statusCode)` returns `req.baseUrl + req.route.path` (the Express template) when a route
matched, `/static/*` for successfully served assets, and otherwise `unmatched`. All routes are registered directly
on the app (no nested routers), so `req.route.path` is the full template. Points to review: static assets and
`GET /` count as application traffic in the RED metrics, and requests that a client aborts are recorded with
`status_code="499"`.

| Field | Student entry |
|---|---|
| Identified issue | _pending_ |
| Manual correction | _pending_ |
| Verification evidence | _pending_ |
| Final status | PENDING |

---

## A6. Histogram buckets

**Audit checklist**

- [ ] Buckets are exactly `0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5` (+Inf) seconds.
- [ ] A bucket boundary sits at the 0.5 s alert threshold, so "above 500 ms" is measured precisely.
- [ ] `/api/fast` observations land in the low buckets and `/api/slow` (~0.8 s) in the `le="1"` bucket.
- [ ] p50, p95 and p99 can be calculated with `histogram_quantile`.

**Initial AI implementation**
`LATENCY_BUCKETS` in `app/src/metrics.js`. Durations come from `process.hrtime.bigint()` and are recorded in
seconds. Tests check the exact `le` list and bucket placement for slow and fast requests. Known limitation:
`histogram_quantile` interpolates inside a bucket, so a constant 800 ms latency is reported as p95 ≈ 975 ms
(somewhere in the 0.5–1 s bucket).

| Field | Student entry |
|---|---|
| Identified issue | _pending_ |
| Manual correction | _pending_ |
| Verification evidence | _pending_ |
| Final status | PENDING |

---

## A7. Gauge cleanup

**Audit checklist**

- [ ] `http_active_requests` goes up while requests are in flight (for example during the latency script).
- [ ] It returns to 0 after successful, failed (500) and client-aborted requests.
- [ ] It is never decremented twice for one request (no negative values).
- [ ] Monitoring requests (`/metrics`, `/health`) do not change it.

**Initial AI implementation**
The gauge is incremented in `requestContext.js` when a request starts and decremented once, in the guarded
completion handler that runs on `finish` or `close`. `/api/slow` clears its timer if the client disconnects.
Covered by three tests: during and after a slow request, after ten concurrent 500s, and after a client abort
(the abort test also checks `status_code=499` and a `WARN` log).

| Field | Student entry |
|---|---|
| Identified issue | _pending_ |
| Manual correction | _pending_ |
| Verification evidence | _pending_ |
| Final status | PENDING |

---

## A8. Symptom-based alerting

**Audit checklist**

- [ ] Alerts measure user-visible symptoms (error ratio and latency), not causes (CPU, memory).
- [ ] `HighErrorRate`: 5xx ratio > 5% over `[1m]`, `for: 30s`, `severity: critical`.
- [ ] `HighLatency`: p95 > 0.5 s over `[1m]`, `for: 30s`, `severity: warning`.
- [ ] Each alert has `summary`, `description`, `troubleshooting` and `runbook` annotations.
- [ ] Both alerts visibly move through INACTIVE → PENDING → FIRING → INACTIVE.

**Initial AI implementation**
`prometheus/alerts.yml`. Unit tests in `prometheus/tests/alerts.test.yml` (run with `promtool test rules`) cover
PENDING (no alert yet) at 20 s and FIRING at 60 s, including the exact rendered annotations.

| Field | Student entry |
|---|---|
| Identified issue | _pending_ |
| Manual correction | _pending_ |
| Verification evidence | _pending_ |
| Final status | PENDING |

---

## A9. Minimum traffic thresholds

**Audit checklist**

- [ ] Both alert expressions include `and sum(rate(...[1m])) > 0.5` (more than about 30 requests per minute).
- [ ] With zero traffic neither alert fires (NaN or empty results, not false positives).
- [ ] A few isolated errors at very low traffic do not fire `HighErrorRate`.
- [ ] The provided traffic scripts exceed the threshold comfortably (about 8–10 req/s).

**Initial AI implementation**
Traffic guard joined with `and` in both rules. promtool scenarios 2 (100% errors at 0.2 req/s → no alert) and
3 (flat counters → no alert for either rule) check the guards. The 0.5 req/s value suits the classroom demo and
would need tuning to real traffic in production.

| Field | Student entry |
|---|---|
| Identified issue | _pending_ |
| Manual correction | _pending_ |
| Verification evidence | _pending_ |
| Final status | PENDING |

---

## A10. Alert-fatigue prevention

**Audit checklist**

- [ ] `for: 30s` filters out short spikes (PENDING resets if the condition clears).
- [ ] Alertmanager groups notifications (`group_by: [alertname, severity]`, `group_wait`, `group_interval`).
- [ ] `repeat_interval` avoids re-notifying every few seconds.
- [ ] `send_resolved: true` closes the loop when an incident ends.
- [ ] Shortened classroom windows are documented as unsuitable for production (README).

**Initial AI implementation**
`alertmanager/alertmanager.yml`: `group_wait 10s`, `group_interval 30s`, `repeat_interval 1h`, single local
webhook receiver with `send_resolved: true`. No inhibition rule, on purpose, so that both alerts can be verified
independently (explained in the file and in the README). The README section *Production considerations* covers
SLO burn-rate alerts, severity routing, inhibition, silences and alert review.

| Field | Student entry |
|---|---|
| Identified issue | _pending_ |
| Manual correction | _pending_ |
| Verification evidence | _pending_ |
| Final status | PENDING |

---

## A11. Container security

**Audit checklist**

- [ ] The application container runs as a non-root user (`docker compose exec app id` → uid 1000 `node`).
- [ ] Image versions are pinned exactly (no `latest`).
- [ ] Only production dependencies are installed in the image (`npm ci --omit=dev`, multi-stage build).
- [ ] `.dockerignore` keeps `node_modules`, tests, `.env` and `.git` out of the build context.
- [ ] No real credentials are committed. `.env` is git-ignored and `.env.example` has placeholders only.
- [ ] Host ports are bound to `127.0.0.1`.
- [ ] Health checks are defined for all services.

**Initial AI implementation**
`app/Dockerfile` (multi-stage, `USER node`, `HEALTHCHECK`) and `alert-receiver/Dockerfile` (`USER node`). In
`docker-compose.yml`, `app` and `alert-receiver` use `read_only: true`, `cap_drop: [ALL]` and
`no-new-privileges`. Third-party images run as their images' default non-root users (Prometheus and Alertmanager
as `nobody`, Grafana as uid 472). Points to review: Grafana anonymous **Viewer** access is enabled and the admin
password defaults to `admin` when no `.env` is provided. Both are acceptable only because the ports are bound to
localhost for a local demo.

| Field | Student entry |
|---|---|
| Identified issue | _pending_ |
| Manual correction | _pending_ |
| Verification evidence | _pending_ |
| Final status | PENDING |

---

## Notes from the AI's pre-delivery review

These are observations the AI made while building the draft. They are listed for transparency and are **not**
student audit findings.

1. Container ERROR logs initially showed only 10 stack frames (V8 default). The AI added `Error.stackTraceLimit = 50`
   before delivery (see A3).
2. When a latency test ran just before an error test, `HighLatency` fired briefly because slow requests were still
   inside its 1-minute window. This is correct behaviour. The README asks for scenarios to run one at a time.
3. The AI sandbox needed a proxy-aware copy of the Dockerfile to download npm packages. The committed Dockerfile is
   unchanged and still needs to be built on Docker Desktop.
