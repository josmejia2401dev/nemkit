'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { createLogger } = require('../src/packages/adapters/logger');
const { createRequestLogger } = require('../src/packages/http/middlewares/request-logger');
const { createErrorMiddleware } = require('../src/packages/http/error-middleware');
const { requestIdMiddleware } = require('../src/packages/http/request-id');
const { RequestContext } = require('../src/packages/core/observability/request-context');
const { metricsRegistry, createMetricsRegistry } = require('../src/packages/core/observability/metrics');
const { HttpError } = require('../src/packages/core/errors');

test('logger redacta secretos, trunca valores y adjunta contexto de request', () => {
  const entries = [];
  const logger = createLogger({
    fileEnabled: false,
    consoleEnabled: false,
    captureProcessEvents: false,
    maxStringLength: 20,
    contextProvider: () => ({ requestId: 'req-1', companyId: 7, actorType: 'company' }),
    customTransports: [(entry) => entries.push(entry)],
  });
  logger.event('info', 'auth.login.succeeded', {
    password: 'secret',
    nested: { token: 'abc', email: 'user@example.com' },
    note: 'x'.repeat(50),
  });
  assert.equal(entries.length, 1);
  const entry = entries[0];
  assert.equal(entry.event, 'auth.login.succeeded');
  assert.equal(entry.message, 'auth.login.succeeded');
  assert.equal(entry.requestId, 'req-1');
  assert.equal(entry.companyId, 7);
  assert.equal(entry.actorType, 'company');
  assert.equal(entry.password, '[REDACTED]');
  assert.equal(entry.nested.token, '[REDACTED]');
  assert.equal(entry.nested.email, 'user@example.com');
  assert.match(entry.note, /truncated/);
  assert.ok(entry.note.length < 50);
});

test('request logger emite started/completed con ruta plantilla, actor y métricas', async () => {
  const entries = [];
  const logger = {
    event(level, event, meta) { entries.push({ level, event, ...meta }); },
  };
  const loggerWithChild = {
    ...logger,
    child: () => logger,
  };
  const app = express();
  app.use(requestIdMiddleware);
  app.use(RequestContext.middleware());
  app.use(createRequestLogger({ logger: loggerWithChild, appVersion: '1.2.3', skipPaths: [] }));
  app.get('/items/:id', (req, res) => {
    req.user = { id: 9, userId: 9, roles: ['ADMIN'] };
    RequestContext.setUserId(9);
    RequestContext.setActor({ type: 'company', id: 9, companyId: 9, employeeId: null });
    res.json({ ok: true });
  });
  const server = app.listen(0);
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/items/42?token=secret`);
    assert.equal(response.status, 200);
  } finally {
    server.close();
  }
  const started = entries.find((entry) => entry.event === 'http.request.started');
  const completed = entries.find((entry) => entry.event === 'http.request.completed');
  assert.ok(started);
  assert.ok(completed);
  assert.equal(started.requestId, completed.requestId);
  assert.equal(started.path, '/items/42');
  assert.equal(completed.route, 'GET /items/:id');
  assert.equal(completed.statusCode, 200);
  assert.equal(completed.outcome, 'success');
  assert.equal(completed.appVersion, '1.2.3');
  assert.deepEqual(completed.actor, { type: 'company', id: 9, companyId: 9, employeeId: null });
  assert.equal(JSON.stringify(entries).includes('secret'), false);
  const snapshot = metricsRegistry.snapshot();
  assert.ok(snapshot.counters.some((entry) => entry.name === 'http_requests_total' && entry.value >= 1));
  assert.ok(snapshot.histograms.some((entry) => entry.name === 'http_request_duration_ms'));
});

test('error middleware emite http.error y request.completed conserva reason/errorCode', async () => {
  const entries = [];
  const logger = {
    event(level, event, meta) { entries.push({ level, event, ...meta }); },
    child: () => logger,
  };
  const app = express();
  app.use(requestIdMiddleware);
  app.use(RequestContext.middleware());
  app.use(createRequestLogger({ logger, skipPaths: [] }));
  app.get('/boom', () => {
    throw new HttpError(409, 'Plan limitado', { code: 'PLAN_LIMIT_REACHED' });
  });
  app.use(createErrorMiddleware({ logger, environment: 'production' }));
  const server = app.listen(0);
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/boom`);
    assert.equal(response.status, 409);
  } finally {
    server.close();
  }
  const errorEvent = entries.find((entry) => entry.event === 'http.error');
  const completed = entries.find((entry) => entry.event === 'http.request.completed');
  assert.ok(errorEvent);
  assert.equal(errorEvent.statusCode, 409);
  assert.equal(errorEvent.errorCode, 'PLAN_LIMIT_REACHED');
  assert.ok(completed);
  assert.equal(completed.statusCode, 409);
  assert.equal(completed.outcome, 'rejected');
  assert.equal(completed.reason, 'PLAN_LIMIT_REACHED');
  assert.equal(completed.errorCode, 'PLAN_LIMIT_REACHED');
});

test('metrics registry registra contadores, gauges e histogramas', () => {
  const registry = createMetricsRegistry({ buckets: [10, 100] });
  registry.counter('requests_total', { route: '/a' }, 2);
  registry.gauge('in_flight', 3);
  registry.observe('duration_ms', 15, { route: '/a' });
  registry.observe('duration_ms', 50, { route: '/a' });
  const snapshot = registry.snapshot();
  assert.deepEqual(snapshot.counters, [{ name: 'requests_total', labels: { route: '/a' }, value: 2 }]);
  assert.deepEqual(snapshot.gauges, [{ name: 'in_flight', labels: {}, value: 3 }]);
  const histogram = snapshot.histograms[0];
  assert.equal(histogram.count, 2);
  assert.equal(histogram.sum, 65);
  assert.equal(histogram.min, 15);
  assert.equal(histogram.max, 50);
  assert.deepEqual(histogram.buckets, [{ le: 10, count: 0 }, { le: 100, count: 2 }]);
});
