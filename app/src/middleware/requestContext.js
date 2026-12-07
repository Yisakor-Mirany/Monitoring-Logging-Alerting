'use strict';

const { randomUUID } = require('node:crypto');
const { normaliseMethod } = require('../metrics');

/** Paths that are monitoring/health traffic, not user-facing traffic. They are excluded from RED metrics. */
const MONITORING_PATHS = new Set(['/metrics', '/health']);

/** Upper bound on the logged path length so a malicious URL cannot bloat log lines. */
const MAX_LOGGED_PATH_LENGTH = 256;

/**
 * Status code recorded when the client disconnects before a response is sent
 * (the de-facto "499 Client Closed Request" convention popularised by nginx).
 */
const CLIENT_CLOSED_REQUEST = 499;

/**
 * Converts a request into a bounded, low-cardinality route label.
 *
 * - Matched Express routes use the route *template* (e.g. "/api/items/:id"), never the raw URL.
 * - Static UI assets collapse into a single "/static/*" label.
 * - Everything else (404s, scanners, typos) collapses into "unmatched".
 *
 * Query strings, IDs and other dynamic values therefore never become label values.
 */
function resolveRouteLabel(req, statusCode) {
  if (req.route && typeof req.route.path === 'string') {
    return `${req.baseUrl || ''}${req.route.path}`;
  }
  const pathname = (req.originalUrl || req.url || '').split('?')[0];
  if (pathname.startsWith('/static/') && statusCode < 400) {
    return '/static/*';
  }
  return 'unmatched';
}

function levelFor(statusCode, aborted) {
  if (statusCode >= 500) return 'error';
  if (aborted || statusCode >= 400) return 'warn';
  return 'info';
}

/**
 * Per-request middleware that:
 *  1. generates a correlation ID with crypto.randomUUID() and returns it in X-Request-ID,
 *  2. attaches a child logger (req.log) that stamps every log line with that correlationId,
 *  3. tracks in-flight requests (gauge) and records RED metrics when the request ends,
 *  4. writes exactly ONE structured "request completed" log line per request.
 *
 * Both the 'finish' event (response fully sent) and the 'close' event (socket closed, which
 * also fires when a client aborts) are observed, guarded so the work happens exactly once.
 * This guarantees the active-request gauge is always decremented, even for failures and
 * aborted connections.
 */
function requestContext({ logger, metrics, monitoringPaths = MONITORING_PATHS }) {
  return function requestContextMiddleware(req, res, next) {
    const correlationId = randomUUID();
    const startedAt = process.hrtime.bigint();
    const method = normaliseMethod(req.method);
    const path = req.path.length > MAX_LOGGED_PATH_LENGTH
      ? `${req.path.slice(0, MAX_LOGGED_PATH_LENGTH)}...`
      : req.path;
    const isMonitoringRequest = monitoringPaths.has(req.path);

    req.correlationId = correlationId;
    req.log = logger.child({ correlationId });
    res.setHeader('X-Request-ID', correlationId);

    if (!isMonitoringRequest) {
      metrics.httpActiveRequests.inc({ method });
    }

    let completed = false;
    const onComplete = () => {
      if (completed) return;
      completed = true;

      const durationSeconds = Number(process.hrtime.bigint() - startedAt) / 1e9;
      const aborted = !res.writableFinished;
      const statusCode = aborted ? CLIENT_CLOSED_REQUEST : res.statusCode;
      const route = resolveRouteLabel(req, statusCode);

      if (!isMonitoringRequest) {
        const labels = { method, route, status_code: String(statusCode) };
        metrics.httpActiveRequests.dec({ method });
        metrics.httpRequestsTotal.inc(labels);
        metrics.httpRequestDurationSeconds.observe(labels, durationSeconds);
      }

      const fields = {
        method,
        path,
        route,
        status_code: statusCode,
        duration_ms: Math.round(durationSeconds * 1e6) / 1e3,
      };
      const error = res.locals.error;
      if (error) fields.err = error;

      let message = 'request completed';
      if (aborted) message = 'request aborted by client';
      else if (error) message = `request failed: ${error.message}`;

      // Scrapes and health probes are logged at DEBUG so they do not flood INFO-level output.
      const level = isMonitoringRequest && statusCode < 400 ? 'debug' : levelFor(statusCode, aborted);
      req.log[level](fields, message);
    };

    res.once('finish', onComplete);
    res.once('close', onComplete);
    next();
  };
}

module.exports = { requestContext, resolveRouteLabel, MONITORING_PATHS, CLIENT_CLOSED_REQUEST };
