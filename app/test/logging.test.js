'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buildTestApp, UUID_V4 } = require('./helpers');

const REQUIRED_FIELDS = ['timestamp', 'level', 'method', 'path', 'route', 'status_code', 'correlationId', 'duration_ms'];

test('every completed request produces exactly one valid JSON log line with required fields', async () => {
  const ctx = buildTestApp({ errorRate: 0 });
  await request(ctx.app).get('/api/fast');
  await request(ctx.app).get('/api/error');
  await request(ctx.app).get('/api/items/123?debug=1');
  await request(ctx.app).get('/nope');

  // Every raw line must be parseable JSON.
  for (const line of ctx.rawLines) {
    assert.doesNotThrow(() => JSON.parse(line), `not valid JSON: ${line}`);
  }

  const entries = ctx.requestLogs();
  assert.equal(entries.length, 4, 'one completion log per request');
  for (const entry of entries) {
    for (const field of REQUIRED_FIELDS) {
      assert.ok(field in entry, `missing "${field}" in ${JSON.stringify(entry)}`);
    }
    assert.ok(!Number.isNaN(Date.parse(entry.timestamp)), 'timestamp must be ISO-8601');
    assert.equal(typeof entry.duration_ms, 'number');
    assert.equal(typeof entry.status_code, 'number');
    assert.match(entry.correlationId, UUID_V4);
  }

  const [fast, error, item, notFound] = entries;
  assert.equal(fast.level, 'INFO');
  assert.equal(fast.route, '/api/fast');
  assert.equal(error.level, 'INFO', 'a successful /api/error request is INFO');
  assert.equal(item.route, '/api/items/:id');
  assert.equal(item.path, '/api/items/123', 'path is logged without the query string');
  assert.equal(notFound.level, 'WARN', '4xx responses are WARN');
  assert.equal(notFound.route, 'unmatched');
});

test('log correlationId matches the X-Request-ID response header', async () => {
  const ctx = buildTestApp();
  const res = await request(ctx.app).get('/api/fast');
  const [entry] = ctx.requestLogs();
  assert.equal(entry.correlationId, res.headers['x-request-id']);
});

test('correlation IDs are unique across requests', async () => {
  const ctx = buildTestApp();
  const ids = new Set();
  const total = 50;
  const responses = await Promise.all(
    Array.from({ length: total }, () => request(ctx.app).get('/api/fast')),
  );
  for (const res of responses) {
    assert.match(res.headers['x-request-id'], UUID_V4);
    ids.add(res.headers['x-request-id']);
  }
  assert.equal(ids.size, total, 'every response must carry a distinct correlation ID');
  const logged = new Set(ctx.requestLogs().map((e) => e.correlationId));
  assert.deepEqual([...logged].sort(), [...ids].sort());
});

test('HTTP 500 produces an ERROR log with the error message and full stack trace', async () => {
  const ctx = buildTestApp();
  const res = await request(ctx.app).get('/api/error?force=true');
  assert.equal(res.status, 500);
  const [entry] = ctx.requestLogs();
  assert.equal(entry.level, 'ERROR');
  assert.equal(entry.status_code, 500);
  assert.equal(entry.route, '/api/error');
  assert.equal(entry.correlationId, res.headers['x-request-id']);
  assert.ok(entry.err, 'error object must be logged');
  assert.equal(entry.err.message, 'Synthetic failure forced by ?force=true');
  assert.equal(entry.err.type, 'Error');
  assert.match(entry.err.stack, /^Error: Synthetic failure forced by \?force=true\n\s+at /);
  assert.match(entry.err.stack, /app\.js:\d+:\d+/, 'stack must include source file and line');
});

test('sensitive data (authorization headers, cookies, request bodies) is never logged', async () => {
  const ctx = buildTestApp();
  await request(ctx.app)
    .post('/api/fast')
    .set('Authorization', 'Bearer super-secret-token')
    .set('Cookie', 'session=secret-cookie')
    .send({ password: 'hunter2', email: 'student@example.com' });
  await request(ctx.app).get('/api/fast').set('Authorization', 'Basic c2VjcmV0OnNlY3JldA==');
  const all = ctx.rawLines.join('\n');
  for (const secret of ['super-secret-token', 'secret-cookie', 'hunter2', 'student@example.com', 'c2VjcmV0OnNlY3JldA==']) {
    assert.ok(!all.includes(secret), `log output leaked "${secret}"`);
  }
});

test('logger redacts sensitive keys if a developer logs them by mistake', () => {
  const lines = [];
  const { createLogger } = require('../src/logger');
  const logger = createLogger({}, { write: (l) => lines.push(l) });
  logger.info({ password: 'p@ss', headers: { authorization: 'Bearer x', cookie: 'c=1' } }, 'oops');
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.password, '[REDACTED]');
  assert.equal(entry.headers.authorization, '[REDACTED]');
  assert.equal(entry.headers.cookie, '[REDACTED]');
});

test('monitoring requests are logged at DEBUG, not INFO', async () => {
  const ctx = buildTestApp();
  await request(ctx.app).get('/metrics');
  await request(ctx.app).get('/health');
  const levels = ctx.requestLogs().map((e) => e.level);
  assert.deepEqual(levels, ['DEBUG', 'DEBUG']);
});
