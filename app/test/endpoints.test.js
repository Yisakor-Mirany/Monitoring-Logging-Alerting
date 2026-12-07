'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buildTestApp, UUID_V4 } = require('./helpers');

test('GET /api/fast returns 200 immediately with a correlation ID', async () => {
  const { app } = buildTestApp();
  const started = Date.now();
  const res = await request(app).get('/api/fast');
  assert.equal(res.status, 200);
  assert.equal(res.body.endpoint, 'fast');
  assert.match(res.headers['x-request-id'], UUID_V4);
  assert.equal(res.body.correlationId, res.headers['x-request-id']);
  assert.ok(Date.now() - started < 500, 'fast endpoint should respond well under 500ms');
});

test('GET /api/slow returns 200 after roughly 800ms', async () => {
  const { app } = buildTestApp();
  const started = Date.now();
  const res = await request(app).get('/api/slow');
  const elapsed = Date.now() - started;
  assert.equal(res.status, 200);
  assert.equal(res.body.delay_ms, 800);
  assert.ok(elapsed >= 790, `expected >= ~800ms, got ${elapsed}ms`);
  assert.ok(elapsed < 3000, `expected < 3000ms, got ${elapsed}ms`);
});

test('GET /api/error?force=true always returns 500', async () => {
  const { app } = buildTestApp({ errorRate: 0 });
  for (let i = 0; i < 5; i += 1) {
    const res = await request(app).get('/api/error?force=true');
    assert.equal(res.status, 500);
    assert.equal(res.body.error, 'Internal Server Error');
    assert.equal(res.body.correlationId, res.headers['x-request-id']);
    assert.equal(res.body.stack, undefined, 'stack traces must not leak to clients');
  }
});

test('GET /api/error fails intermittently according to the configured error rate', async () => {
  const sequence = [0.1, 0.9, 0.2, 0.8];
  let i = 0;
  const { app } = buildTestApp({ errorRate: 0.5, random: () => sequence[i++ % sequence.length] });
  const statuses = [];
  for (let n = 0; n < 4; n += 1) {
    statuses.push((await request(app).get('/api/error')).status);
  }
  assert.deepEqual(statuses, [500, 200, 500, 200]);
});

test('GET /api/error with errorRate=0 succeeds and with errorRate=1 fails', async () => {
  const ok = buildTestApp({ errorRate: 0 });
  assert.equal((await request(ok.app).get('/api/error')).status, 200);
  const bad = buildTestApp({ errorRate: 1 });
  assert.equal((await request(bad.app).get('/api/error')).status, 500);
});

test('GET /health reports ok', async () => {
  const { app } = buildTestApp();
  const res = await request(app).get('/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'ok');
  assert.match(res.headers['x-request-id'], UUID_V4);
});

test('unknown paths return 404 JSON with a correlation ID', async () => {
  const { app } = buildTestApp();
  const res = await request(app).get('/does-not-exist');
  assert.equal(res.status, 404);
  assert.equal(res.body.correlationId, res.headers['x-request-id']);
});

test('the dashboard and its static assets are served', async () => {
  const { app } = buildTestApp();
  const page = await request(app).get('/');
  assert.equal(page.status, 200);
  assert.match(page.text, /Observability Demo/);
  assert.equal((await request(app).get('/static/main.js')).status, 200);
  assert.equal((await request(app).get('/static/styles.css')).status, 200);
});
