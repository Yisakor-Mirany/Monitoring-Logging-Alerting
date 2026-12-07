'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createReceiver, createJsonLogger } = require('../src/receiver');

const samplePayload = {
  version: '4',
  status: 'firing',
  receiver: 'local-webhook',
  groupKey: '{}:{alertname="HighErrorRate"}',
  alerts: [
    {
      status: 'firing',
      labels: { alertname: 'HighErrorRate', severity: 'critical' },
      annotations: { summary: 'High 5xx error rate', description: 'desc' },
      startsAt: '2026-01-01T00:00:00Z',
      endsAt: '0001-01-01T00:00:00Z',
      fingerprint: 'abc123',
    },
  ],
};

async function withServer(fn) {
  const lines = [];
  const logger = createJsonLogger((line) => lines.push(line));
  const { server, notifications } = createReceiver({ logger });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn({ base, lines, notifications });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('records an Alertmanager webhook notification as a structured JSON log', async () => {
  await withServer(async ({ base, lines, notifications }) => {
    const res = await fetch(`${base}/alerts`, { method: 'POST', body: JSON.stringify(samplePayload) });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { received: 1 });

    const entry = JSON.parse(lines[0]);
    assert.equal(entry.level, 'WARN');
    assert.equal(entry.event, 'alert_notification');
    assert.equal(entry.alertname, 'HighErrorRate');
    assert.equal(entry.alert_status, 'firing');
    assert.equal(entry.severity, 'critical');
    assert.ok(!Number.isNaN(Date.parse(entry.timestamp)));

    assert.equal(notifications.length, 1);
    const listing = await (await fetch(`${base}/alerts`)).json();
    assert.equal(listing.count, 1);
  });
});

test('resolved notifications are logged at INFO', async () => {
  await withServer(async ({ base, lines }) => {
    const resolved = {
      ...samplePayload,
      status: 'resolved',
      alerts: [{ ...samplePayload.alerts[0], status: 'resolved' }],
    };
    await fetch(`${base}/alerts`, { method: 'POST', body: JSON.stringify(resolved) });
    assert.equal(JSON.parse(lines[0]).level, 'INFO');
  });
});

test('rejects invalid JSON with 400 and logs a warning', async () => {
  await withServer(async ({ base, lines }) => {
    const res = await fetch(`${base}/alerts`, { method: 'POST', body: '{not json' });
    assert.equal(res.status, 400);
    assert.equal(JSON.parse(lines[0]).level, 'WARN');
  });
});

test('health endpoint responds ok', async () => {
  await withServer(async ({ base }) => {
    const res = await fetch(`${base}/health`);
    assert.equal(res.status, 200);
  });
});
