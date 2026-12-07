'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const request = require('supertest');
const { buildTestApp, parseMetrics, gaugeTotal, sleep } = require('./helpers');
const { createMetrics, LATENCY_BUCKETS } = require('../src/metrics');

test('GET /metrics exposes the three RED metrics in Prometheus format', async () => {
  const { app } = buildTestApp();
  await request(app).get('/api/fast');
  const res = await request(app).get('/metrics');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /^text\/plain;.*version=0\.0\.4/);
  assert.match(res.text, /# TYPE http_requests_total counter/);
  assert.match(res.text, /# TYPE http_request_duration_seconds histogram/);
  assert.match(res.text, /# TYPE http_active_requests gauge/);
  assert.match(res.text, /http_requests_total\{method="GET",route="\/api\/fast",status_code="200"\} 1/);
});

test('default process metrics are collected in the production configuration', async () => {
  const metrics = createMetrics();
  const text = await metrics.registry.metrics();
  assert.match(text, /process_cpu_seconds_total/);
});

test('histogram uses the required latency buckets', async () => {
  const { app } = buildTestApp();
  await request(app).get('/api/fast');
  const samples = parseMetrics((await request(app).get('/metrics')).text);
  const les = samples
    .filter((s) => s.name === 'http_request_duration_seconds_bucket' && s.labels.route === '/api/fast')
    .map((s) => s.labels.le);
  assert.deepEqual(les, [...LATENCY_BUCKETS.map(String), '+Inf']);
});

test('slow requests land above the 0.5s bucket and fast requests below it', async () => {
  const { app } = buildTestApp({ slowDelayMs: 800 });
  await request(app).get('/api/slow');
  await request(app).get('/api/fast');
  const samples = parseMetrics((await request(app).get('/metrics')).text);
  const bucket = (route, le) => samples.find(
    (s) => s.name === 'http_request_duration_seconds_bucket' && s.labels.route === route && s.labels.le === le,
  ).value;
  assert.equal(bucket('/api/slow', '0.5'), 0);
  assert.equal(bucket('/api/slow', '1'), 1);
  assert.equal(bucket('/api/fast', '0.5'), 1);
});

test('metric labels stay bounded: no IDs, query strings, raw URLs or monitoring paths', async () => {
  const { app } = buildTestApp({ errorRate: 0 });
  const randomIds = [];
  for (let i = 0; i < 25; i += 1) {
    const id = crypto.randomUUID();
    randomIds.push(id);
    await request(app).get(`/api/items/${id}`);
    await request(app).get(`/api/fast?user=${id}&email=user${i}@example.com`);
    await request(app).get(`/random/${id}`);
    await request(app).get(`/static/${id}.js`);
  }
  await request(app).get('/health');
  await request(app).get('/metrics');
  await request(app).get('/api/error?force=true');

  const text = (await request(app).get('/metrics')).text;
  const samples = parseMetrics(text).filter((s) => s.name.startsWith('http_'));

  for (const id of randomIds) {
    assert.ok(!text.includes(id), `metric output contains dynamic value ${id}`);
  }
  assert.ok(!text.includes('@example.com'), 'metric output contains an email address');
  assert.ok(!text.includes('?'), 'metric output contains a query string');

  const allowedLabelNames = new Set(['method', 'route', 'status_code', 'le']);
  for (const s of samples) {
    for (const name of Object.keys(s.labels)) {
      assert.ok(allowedLabelNames.has(name), `unexpected label "${name}"`);
    }
  }

  const routes = new Set(samples.filter((s) => s.labels.route).map((s) => s.labels.route));
  assert.deepEqual([...routes].sort(), ['/api/error', '/api/fast', '/api/items/:id', 'unmatched'].sort());

  const series = new Set(
    samples
      .filter((s) => s.name === 'http_requests_total')
      .map((s) => JSON.stringify(s.labels)),
  );
  // 100 distinct URLs collapsed into a handful of series.
  assert.ok(series.size <= 5, `expected <= 5 http_requests_total series, got ${series.size}`);
});

test('/metrics and /health are excluded from RED metrics', async () => {
  const { app, metrics } = buildTestApp();
  await request(app).get('/health');
  await request(app).get('/metrics');
  const counter = await metrics.registry.getSingleMetric('http_requests_total').get();
  assert.equal(counter.values.length, 0);
});

test('unknown HTTP methods collapse into the OTHER label', async () => {
  const { app } = buildTestApp();
  await request(app).purge('/api/fast');
  const samples = parseMetrics((await request(app).get('/metrics')).text);
  const methods = new Set(samples.filter((s) => s.name === 'http_requests_total').map((s) => s.labels.method));
  assert.deepEqual([...methods], ['OTHER']);
});

test('active request gauge rises during a request and returns to zero afterwards', async () => {
  const { app, metrics } = buildTestApp({ slowDelayMs: 300 });
  // Calling .then() starts the supertest request without awaiting it yet.
  const responsePromise = request(app).get('/api/slow').then((res) => res);
  await sleep(100);
  assert.equal(await gaugeTotal(metrics), 1, 'one request in flight');
  await responsePromise;
  assert.equal(await gaugeTotal(metrics), 0);
});

test('active request gauge is decremented after failed (500) requests', async () => {
  const { app, metrics } = buildTestApp();
  await Promise.all(Array.from({ length: 10 }, () => request(app).get('/api/error?force=true')));
  assert.equal(await gaugeTotal(metrics), 0);
});

test('active request gauge is decremented when the client aborts the connection', async () => {
  const ctx = buildTestApp({ slowDelayMs: 2000 });
  const server = http.createServer(ctx.app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/slow' });
    req.on('error', () => {}); // expected: socket hang up
    await sleep(150);
    assert.equal(await gaugeTotal(ctx.metrics), 1, 'request should be in flight');
    req.destroy();
    await sleep(150);
    assert.equal(await gaugeTotal(ctx.metrics), 0, 'gauge must return to zero after abort');

    const entry = ctx.requestLogs().find((e) => e.route === '/api/slow');
    assert.equal(entry.status_code, 499);
    assert.equal(entry.level, 'WARN');
    assert.equal(entry.message, 'request aborted by client');

    const counter = await ctx.metrics.registry.getSingleMetric('http_requests_total').get();
    assert.deepEqual(counter.values.map((v) => v.labels), [{ method: 'GET', route: '/api/slow', status_code: '499' }]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
