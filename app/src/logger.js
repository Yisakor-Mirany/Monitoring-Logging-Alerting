'use strict';

const pino = require('pino');

/**
 * Creates the application's structured JSON logger.
 *
 * Output shape (one JSON object per line on stdout):
 *   {"level":"INFO","timestamp":"2026-01-01T00:00:00.000Z","service":"web-app","message":"...",...}
 *
 * - Levels are rendered as upper-case labels (INFO, WARN, ERROR) instead of pino's numeric levels.
 * - Timestamps are ISO-8601 UTC strings under the "timestamp" key.
 * - Redaction is defence in depth: request bodies and headers are never passed to the logger,
 *   but if a developer ever logs them by mistake the sensitive paths below are censored.
 *
 * @param {object} [options]
 * @param {string} [options.level]       minimum level (default "info")
 * @param {string} [options.serviceName] value of the "service" field
 * @param {import('stream').Writable|{write: Function}} [destination] defaults to stdout; tests inject a buffer
 */
function createLogger({ level = 'info', serviceName = 'web-app' } = {}, destination) {
  const options = {
    level,
    messageKey: 'message',
    base: { service: serviceName },
    timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
    formatters: {
      level: (label) => ({ level: label.toUpperCase() }),
    },
    serializers: {
      err: pino.stdSerializers.err,
    },
    redact: {
      paths: [
        'password',
        '*.password',
        'authorization',
        '*.authorization',
        'headers.authorization',
        'headers.cookie',
        '*.headers.authorization',
        '*.headers.cookie',
        'body',
        '*.body',
      ],
      censor: '[REDACTED]',
    },
  };
  return destination ? pino(options, destination) : pino(options);
}

module.exports = { createLogger };
