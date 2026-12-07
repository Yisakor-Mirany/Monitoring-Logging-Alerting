'use strict';

const http = require('node:http');

const MAX_BODY_BYTES = 1024 * 1024; // Alertmanager payloads are small; reject anything huge.
const MAX_STORED_NOTIFICATIONS = 100;

/**
 * Minimal structured JSON logger (no dependencies). One JSON object per line.
 * Levels follow the same INFO/WARN/ERROR convention as the main application.
 */
function createJsonLogger(write = (line) => process.stdout.write(line), service = 'alert-receiver') {
  const log = (level) => (fields, message) => {
    write(`${JSON.stringify({ level, timestamp: new Date().toISOString(), service, message, ...fields })}\n`);
  };
  return { info: log('INFO'), warn: log('WARN'), error: log('ERROR') };
}

/**
 * Converts an Alertmanager webhook payload (version 4) into one flat record per alert.
 * See https://prometheus.io/docs/alerting/latest/configuration/#webhook_config
 */
function summariseNotification(payload) {
  const alerts = Array.isArray(payload.alerts) ? payload.alerts : [];
  return alerts.map((alert) => ({
    notification_status: payload.status,
    alert_status: alert.status,
    alertname: alert.labels?.alertname,
    severity: alert.labels?.severity,
    summary: alert.annotations?.summary,
    description: alert.annotations?.description,
    runbook: alert.annotations?.runbook,
    startsAt: alert.startsAt,
    endsAt: alert.endsAt,
    fingerprint: alert.fingerprint,
    receiver: payload.receiver,
    groupKey: payload.groupKey,
  }));
}

function createReceiver({ logger = createJsonLogger() } = {}) {
  const notifications = [];

  const sendJson = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(res, 200, { status: 'ok' });
    }

    // Read-only view of recent notifications, handy for QA evidence.
    if (req.method === 'GET' && url.pathname === '/alerts') {
      return sendJson(res, 200, { count: notifications.length, notifications });
    }

    if (req.method === 'POST' && url.pathname === '/alerts') {
      let size = 0;
      const chunks = [];
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          logger.warn({ size_bytes: size }, 'webhook payload too large, rejected');
          sendJson(res, 413, { error: 'Payload Too Large' });
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (res.writableEnded) return;
        let payload;
        try {
          payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch (err) {
          logger.warn({ error_message: err.message }, 'invalid JSON webhook payload');
          return sendJson(res, 400, { error: 'Invalid JSON' });
        }

        const records = summariseNotification(payload);
        const receivedAt = new Date().toISOString();
        for (const record of records) {
          const level = record.alert_status === 'firing' ? 'warn' : 'info';
          logger[level]({ event: 'alert_notification', ...record }, `alert ${record.alert_status}: ${record.alertname}`);
        }
        notifications.push({ receivedAt, status: payload.status, alerts: records });
        if (notifications.length > MAX_STORED_NOTIFICATIONS) notifications.shift();

        return sendJson(res, 200, { received: records.length });
      });
      return undefined;
    }

    return sendJson(res, 404, { error: 'Not Found' });
  });

  return { server, notifications };
}

module.exports = { createReceiver, createJsonLogger, summariseNotification };
