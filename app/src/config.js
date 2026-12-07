'use strict';

/**
 * Centralised, validated configuration read from environment variables.
 * Every value has a safe default so the service starts without a .env file.
 */

function readNumber(name, fallback, { min = -Infinity, max = Infinity } = {}) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`Invalid value for ${name}: "${raw}" (expected a number between ${min} and ${max})`);
  }
  return value;
}

function loadConfig() {
  return {
    port: readNumber('PORT', 3000, { min: 1, max: 65535 }),
    serviceName: process.env.SERVICE_NAME || 'web-app',
    logLevel: process.env.LOG_LEVEL || 'info',
    // Probability (0..1) that GET /api/error fails when ?force=true is NOT supplied.
    errorRate: readNumber('ERROR_RATE', 0.3, { min: 0, max: 1 }),
    // Artificial delay used by GET /api/slow.
    slowDelayMs: readNumber('SLOW_DELAY_MS', 800, { min: 0, max: 60000 }),
  };
}

module.exports = { loadConfig };
