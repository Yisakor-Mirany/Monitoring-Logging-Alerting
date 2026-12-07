'use strict';

const path = require('node:path');
const express = require('express');
const { createMetrics } = require('./metrics');
const { requestContext } = require('./middleware/requestContext');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

/**
 * Builds the Express application. All dependencies are injectable so tests can capture
 * logs, use an isolated metrics registry and make the intermittent error deterministic.
 *
 * @param {object} deps
 * @param {import('pino').Logger} deps.logger
 * @param {ReturnType<typeof createMetrics>} [deps.metrics]
 * @param {number} [deps.errorRate=0.3]   probability that /api/error fails without ?force=true
 * @param {number} [deps.slowDelayMs=800] artificial delay for /api/slow
 * @param {() => number} [deps.random=Math.random]
 */
function createApp({
  logger,
  metrics = createMetrics(),
  errorRate = 0.3,
  slowDelayMs = 800,
  random = Math.random,
}) {
  if (!logger) throw new Error('createApp requires a logger');

  const app = express();
  const startedAt = Date.now();

  app.disable('x-powered-by');
  app.set('trust proxy', false);

  // Must be first so every request (including 404s and errors) gets a correlation ID, a log line and metrics.
  app.use(requestContext({ logger, metrics }));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  // ---------- Web dashboard ----------
  app.get('/', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });
  app.use('/static', express.static(PUBLIC_DIR, { index: false, maxAge: '1h' }));

  // ---------- Demo API ----------
  app.get('/api/fast', (req, res) => {
    res.status(200).json({
      endpoint: 'fast',
      message: 'Fast response',
      correlationId: req.correlationId,
    });
  });

  app.get('/api/slow', (req, res) => {
    const timer = setTimeout(() => {
      res.status(200).json({
        endpoint: 'slow',
        message: `Slow response after ${slowDelayMs}ms simulated delay`,
        delay_ms: slowDelayMs,
        correlationId: req.correlationId,
      });
    }, slowDelayMs);
    // If the client disconnects, stop the pending work instead of writing to a closed socket.
    res.once('close', () => clearTimeout(timer));
  });

  app.get('/api/error', (req, res) => {
    const forced = req.query.force === 'true';
    if (forced || random() < errorRate) {
      const error = new Error(
        forced
          ? 'Synthetic failure forced by ?force=true'
          : 'Simulated intermittent downstream failure',
      );
      error.code = forced ? 'SYNTHETIC_FORCED_FAILURE' : 'SYNTHETIC_INTERMITTENT_FAILURE';
      throw error; // Express 5 forwards synchronous throws to the error handler.
    }
    res.status(200).json({
      endpoint: 'error',
      message: 'The intermittent error endpoint succeeded this time',
      correlationId: req.correlationId,
    });
  });

  // Demonstrates route normalisation: the metric label is "/api/items/:id", never "/api/items/42".
  app.get('/api/items/:id', (req, res) => {
    res.status(200).json({
      endpoint: 'items',
      id: String(req.params.id).slice(0, 64),
      correlationId: req.correlationId,
    });
  });

  // ---------- Monitoring endpoints (excluded from RED metrics) ----------
  app.get('/health', (req, res) => {
    res.status(200).json({
      status: 'ok',
      uptime_seconds: Math.round((Date.now() - startedAt) / 1000),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/metrics', async (req, res, next) => {
    try {
      const body = await metrics.registry.metrics();
      res.setHeader('Content-Type', metrics.registry.contentType);
      res.status(200).send(body);
    } catch (err) {
      next(err);
    }
  });

  // ---------- Fallbacks ----------
  app.use((req, res) => {
    res.status(404).json({ error: 'Not Found', correlationId: req.correlationId });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
    // The request-completion log line (requestContext) picks this up and logs message + stack at ERROR.
    res.locals.error = err;
    if (res.headersSent) {
      res.end();
      return;
    }
    res.status(status).json({
      error: status >= 500 ? 'Internal Server Error' : err.message,
      correlationId: req.correlationId,
    });
  });

  return app;
}

module.exports = { createApp };
