'use strict';

const client = require('prom-client');

/** Latency buckets in seconds (assignment requirement). */
const LATENCY_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5];

/** HTTP methods we label explicitly; anything else collapses into "OTHER". */
const KNOWN_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

/**
 * Builds an isolated Prometheus registry with the RED metrics used by the app.
 * A fresh registry per app instance keeps automated tests independent.
 */
function createMetrics({ collectDefault = true } = {}) {
  const registry = new client.Registry();

  if (collectDefault) {
    // Process/runtime metrics (CPU, memory, event-loop lag). These carry no request labels.
    client.collectDefaultMetrics({ register: registry });
  }

  const httpRequestsTotal = new client.Counter({
    name: 'http_requests_total',
    help: 'Total number of completed HTTP requests, by method, normalised route and status code.',
    labelNames: ['method', 'route', 'status_code'],
    registers: [registry],
  });

  const httpRequestDurationSeconds = new client.Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP request latency in seconds, by method, normalised route and status code.',
    labelNames: ['method', 'route', 'status_code'],
    buckets: LATENCY_BUCKETS,
    registers: [registry],
  });

  const httpActiveRequests = new client.Gauge({
    name: 'http_active_requests',
    help: 'Number of HTTP requests currently being processed (in flight), by method.',
    labelNames: ['method'],
    registers: [registry],
  });

  return { registry, httpRequestsTotal, httpRequestDurationSeconds, httpActiveRequests };
}

function normaliseMethod(method) {
  const upper = String(method || '').toUpperCase();
  return KNOWN_METHODS.has(upper) ? upper : 'OTHER';
}

module.exports = { createMetrics, normaliseMethod, LATENCY_BUCKETS };
