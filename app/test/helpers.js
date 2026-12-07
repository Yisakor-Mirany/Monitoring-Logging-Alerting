'use strict';

const { createLogger } = require('../src/logger');
const { createMetrics } = require('../src/metrics');
const { createApp } = require('../src/app');

/**
 * Builds an app whose log output is captured in memory (one raw JSON string per line)
 * and whose metrics live in an isolated registry.
 */
function buildTestApp(overrides = {}) {
  const lines = [];
  const destination = { write: (chunk) => { lines.push(...String(chunk).split('\n').filter(Boolean)); } };
  const logger = createLogger({ level: 'debug', serviceName: 'web-app-test' }, destination);
  const metrics = createMetrics({ collectDefault: false });
  const app = createApp({ logger, metrics, slowDelayMs: 800, errorRate: 0.3, ...overrides });

  return {
    app,
    metrics,
    rawLines: lines,
    logs: () => lines.map((line) => JSON.parse(line)),
    requestLogs: () => lines.map((line) => JSON.parse(line)).filter((entry) => 'status_code' in entry),
  };
}

/** Parses Prometheus text exposition format into [{name, labels, value}] samples. */
function parseMetrics(text) {
  const samples = [];
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{(.*)\})?\s+(\S+)$/);
    if (!match) continue;
    const labels = {};
    if (match[3]) {
      for (const pair of match[3].matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\.)*)"/g)) {
        labels[pair[1]] = pair[2];
      }
    }
    samples.push({ name: match[1], labels, value: Number(match[4]) });
  }
  return samples;
}

async function gaugeTotal(metrics, name = 'http_active_requests') {
  const metric = await metrics.registry.getSingleMetric(name).get();
  return metric.values.reduce((sum, v) => sum + v.value, 0);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

module.exports = { buildTestApp, parseMetrics, gaugeTotal, sleep, UUID_V4 };
