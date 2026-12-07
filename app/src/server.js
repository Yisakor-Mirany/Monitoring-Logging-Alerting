'use strict';

// V8 keeps only 10 stack frames by default; keep more so ERROR logs carry the complete trace.
Error.stackTraceLimit = 50;

const { loadConfig } = require('./config');
const { createLogger } = require('./logger');
const { createMetrics } = require('./metrics');
const { createApp } = require('./app');

const config = loadConfig();
const logger = createLogger({ level: config.logLevel, serviceName: config.serviceName });
const metrics = createMetrics();
const app = createApp({
  logger,
  metrics,
  errorRate: config.errorRate,
  slowDelayMs: config.slowDelayMs,
});

const server = app.listen(config.port, '0.0.0.0', () => {
  logger.info(
    { port: config.port, error_rate: config.errorRate, slow_delay_ms: config.slowDelayMs },
    'server started',
  );
});

// Keep-alive timeout slightly above common proxy defaults to avoid racing connection reuse.
server.keepAliveTimeout = 65000;

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutdown signal received, draining connections');
  server.close((err) => {
    if (err) {
      logger.error({ err }, 'error while closing HTTP server');
      process.exit(1);
    }
    logger.info('server stopped');
    process.exit(0);
  });
  server.closeIdleConnections();
  // Hard stop if in-flight requests do not finish in time.
  setTimeout(() => {
    logger.warn('forced shutdown after timeout');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason instanceof Error ? reason : new Error(String(reason)) }, 'unhandled promise rejection');
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'uncaught exception, exiting');
  process.exit(1);
});
