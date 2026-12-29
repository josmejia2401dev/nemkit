'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const {
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_RETRY_MARGIN_MS,
  DEFAULT_RETRY_WINDOW_MS,
  isRetryableDbError,
  resolveRetryBudget,
  withDbRetry,
  DbNotReadyError,
} = require('../src/packages/core/resilience');
const { createRequestTimeoutMiddleware } = require('../src/packages/http/middlewares/request-timeout');
const { createDbResilienceMiddleware } = require('../src/packages/http/middlewares/db-resilience');
const { RequestContext } = require('../src/packages/core/observability/request-context');

function mongoError(name, message = 'connection failed', code) {
  const error = new Error(message);
  error.name = name;
  if (code !== undefined) error.code = code;
  return error;
}

test('defaults: timeout 45s y margen 5s dejan 40s de ventana de reintento', () => {
  assert.equal(DEFAULT_REQUEST_TIMEOUT_MS, 45000);
  assert.equal(DEFAULT_RETRY_MARGIN_MS, 5000);
  assert.equal(DEFAULT_RETRY_WINDOW_MS, 40000);

  const budget = resolveRetryBudget({ startedAt: 1000 });
  assert.deepEqual(budget, {
    timeoutMs: 45000,
    marginMs: 5000,
    retryWindowMs: 40000,
    startedAt: 1000,
    deadlineAt: 41000,
  });
});

test('resolveRetryBudget acota un margen inválido o mayor al timeout', () => {
  const clamped = resolveRetryBudget({ timeoutMs: 1000, marginMs: 5000, startedAt: 10 });
  assert.equal(clamped.timeoutMs, 1000);
  assert.equal(clamped.marginMs, 999);
  assert.equal(clamped.retryWindowMs, 1);
  assert.equal(clamped.deadlineAt, 11);
});

test('resolveRetryBudget usa el inicio del request desde RequestContext', () => {
  const startedAtMs = Date.now() - 5000;
  const { budget, contextStartedAt } = RequestContext.run({ startedAtMs }, () => ({
    budget: resolveRetryBudget(),
    contextStartedAt: RequestContext.getStartedAtMs(),
  }));
  assert.equal(budget.startedAt, startedAtMs);
  assert.equal(budget.deadlineAt, startedAtMs + 40000);
  assert.equal(contextStartedAt, startedAtMs);
});

test('isRetryableDbError clasifica solo fallas de conexión/red', () => {
  for (const error of [
    mongoError('MongoNetworkError'),
    mongoError('MongoServerSelectionError'),
    mongoError('MongooseServerSelectionError'),
    mongoError('MongoTimeoutError'),
    mongoError('MongoTopologyClosedError'),
    mongoError('Error', 'connect ECONNREFUSED', 'ECONNREFUSED'),
    mongoError('Error', 'socket hang up', 'ECONNRESET'),
    mongoError('MongooseError', 'Operation `users.find()` buffering timed out after 10000ms'),
    new DbNotReadyError(),
  ]) {
    assert.equal(isRetryableDbError(error), true, `${error.name}: ${error.message}`);
  }

  for (const error of [
    Object.assign(new Error('duplicate'), { code: 11000 }),
    Object.assign(new Error('validation'), { name: 'ValidationError' }),
    Object.assign(new Error('cast'), { name: 'CastError' }),
    mongoError('MongoServerError', 'bad query'),
    new Error('plain error'),
    null,
  ]) {
    assert.equal(isRetryableDbError(error), false, String(error?.name));
  }
});

test('withDbRetry reintenta con backoff custom y devuelve el resultado', async () => {
  let clock = 1000;
  const delays = [];
  const attempts = [];

  const result = await withDbRetry(async ({ attempt }) => {
    attempts.push(attempt);
    if (attempt < 3) throw mongoError('MongoServerSelectionError');
    return 'ok';
  }, {
    timeoutMs: 45000,
    marginMs: 5000,
    startedAt: 1000,
    baseDelayMs: 100,
    maxDelayMs: 1000,
    backoffFactor: 2,
    now: () => clock,
    sleep: async (ms) => { delays.push(ms); clock += ms; },
  });

  assert.equal(result, 'ok');
  assert.deepEqual(attempts, [1, 2, 3]);
  assert.deepEqual(delays, [100, 200]);
});

test('withDbRetry no reintenta en el margen final (44s/45s)', async () => {
  let clock = 44000;
  let calls = 0;

  await assert.rejects(
    () => withDbRetry(async () => {
      calls += 1;
      throw mongoError('MongoServerSelectionError');
    }, {
      timeoutMs: 45000,
      marginMs: 5000,
      startedAt: 0,
      now: () => clock,
      sleep: async () => { throw new Error('no debe dormir'); },
    }),
    (error) => {
      assert.equal(error.resilience.attempts, 1);
      assert.equal(error.resilience.retryExhausted, true);
      assert.equal(error.resilience.elapsedMs, 44000);
      return true;
    },
  );
  assert.equal(calls, 1);
});

test('withDbRetry no programa un intento si el backoff cruza el deadline con margen', async () => {
  let clock = 39500;
  let calls = 0;

  await assert.rejects(
    () => withDbRetry(async () => {
      calls += 1;
      throw mongoError('MongoNetworkError');
    }, {
      timeoutMs: 45000,
      marginMs: 5000,
      startedAt: 0,
      baseDelayMs: 1000,
      maxDelayMs: 5000,
      minRemainingMs: 500,
      now: () => clock,
      sleep: async (ms) => { clock += ms; },
    }),
    (error) => {
      assert.equal(error.resilience.attempts, 1);
      assert.equal(error.resilience.retryExhausted, true);
      return true;
    },
  );
  assert.equal(calls, 1);

  // Un poco antes (38s) el siguiente intento sí queda dentro del presupuesto.
  clock = 38000;
  calls = 0;
  const result = await withDbRetry(async () => {
    calls += 1;
    if (calls === 1) throw mongoError('MongoNetworkError');
    return 'recovered';
  }, {
    timeoutMs: 45000,
    marginMs: 5000,
    startedAt: 0,
    baseDelayMs: 1000,
    maxDelayMs: 5000,
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
  });
  assert.equal(result, 'recovered');
  assert.equal(calls, 2);
});

test('withDbRetry no reintenta errores no reintentables', async () => {
  let calls = 0;
  await assert.rejects(
    () => withDbRetry(async () => {
      calls += 1;
      throw Object.assign(new Error('duplicate'), { code: 11000 });
    }, { startedAt: 0, now: () => 1000, timeoutMs: 45000, marginMs: 5000 }),
    (error) => {
      assert.equal(error.resilience.attempts, 1);
      assert.equal(error.resilience.retryExhausted, false);
      return true;
    },
  );
  assert.equal(calls, 1);
});

test('createRequestTimeoutMiddleware marca inicio y responde 504 al vencer', async () => {
  const req = {};
  const nextCalls = [];
  const res = Object.assign(new EventEmitter(), { headersSent: false, writableEnded: false });
  const middleware = createRequestTimeoutMiddleware({ timeoutMs: 25 });
  middleware(req, res, (error) => { nextCalls.push(error); });

  assert.equal(typeof req.requestStartedAt, 'number');
  assert.equal(nextCalls.length, 1);
  assert.equal(nextCalls[0], undefined);
  await new Promise((resolve) => setTimeout(resolve, 45));

  assert.equal(nextCalls.length, 2);
  const respond = nextCalls[1];
  assert.ok(respond instanceof Error);
  assert.equal(respond.statusCode, 504);
  assert.equal(respond.code, 'REQUEST_TIMEOUT');
});

test('createDbResilienceMiddleware espera la conexión y responde 503 si se agota', async () => {
  const calls = [];
  const logger = { warn: () => undefined };
  const mongo = {
    ready: false,
    isReady() { return this.ready; },
    async ensureConnected(options) {
      calls.push(options);
      if (!this.ready) throw new DbNotReadyError('still down');
      return true;
    },
  };
  const middleware = createDbResilienceMiddleware({ mongo, logger });
  const req = { method: 'GET', path: '/api/v1/x', requestStartedAt: 1234 };

  const error = await new Promise((resolve) => middleware(req, {}, resolve));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].startedAt, 1234);
  assert.equal(error.statusCode, 503);
  assert.equal(error.code, 'DB_UNAVAILABLE');

  mongo.ready = false;
  let passed = false;
  const next = (err) => { passed = !err; };
  // Simula reconexión exitosa dentro del presupuesto.
  mongo.ensureConnected = async (options) => {
    calls.push(options);
    mongo.ready = true;
    return true;
  };
  await middleware(req, {}, next);
  assert.equal(passed, true);

  // CORS preflight no toca la base.
  let optionsPassed = false;
  mongo.ensureConnected = async () => { throw new Error('no debe llamarse'); };
  await middleware({ method: 'OPTIONS', path: '/api/v1/x' }, {}, (err) => { optionsPassed = !err; });
  assert.equal(optionsPassed, true);
});
