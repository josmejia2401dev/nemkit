'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { configureFoundation } = require('../src/modules/foundation/context');
const { TurnstileService } = require('../src/modules/foundation/security/guards/turnstile.service');

const warnings = [];

configureFoundation({
  env: { TURNSTILE_VERIFY_URL: '' },
  logger: {
    info() {},
    warn(...args) { warnings.push(args); },
    error() {},
    debug() {},
  },
});

function jsonResponse(payload, { ok = true, status = 200 } = {}) {
  return { ok, status, json: async () => payload };
}

test('Turnstile verifica éxito usando la URL configurada', async () => {
  const seen = [];
  const service = new TurnstileService({
    verifyUrl: 'https://turnstile.test/siteverify',
    fetchImpl: async (url, options) => {
      seen.push({ url, options });
      return jsonResponse({ success: true, hostname: 'app.example', action: 'register' });
    },
  });

  const result = await service.verify({
    secret: 'secret',
    token: 'token',
    ip: '1.2.3.4',
    action: 'register',
    hostnames: ['app.example'],
  });

  assert.deepEqual(result, {
    success: true,
    errorCode: null,
    hostname: 'app.example',
    action: 'register',
  });
  assert.equal(seen[0].url, 'https://turnstile.test/siteverify');
  assert.equal(seen[0].options.method, 'POST');
  assert.equal(seen[0].options.body.get('secret'), 'secret');
  assert.equal(seen[0].options.body.get('response'), 'token');
  assert.equal(seen[0].options.body.get('remoteip'), '1.2.3.4');
});

test('Turnstile rechaza cuando la action no coincide', async () => {
  const service = new TurnstileService({
    verifyUrl: 'https://turnstile.test/siteverify',
    fetchImpl: async () => jsonResponse({ success: true, hostname: 'app.example', action: 'login' }),
  });

  const result = await service.verify({
    secret: 'secret',
    token: 'token',
    action: 'register',
    hostnames: ['app.example'],
  });

  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'action-mismatch');
});

test('Turnstile falla cerrado ante red inalcanzable y timeout', async () => {
  warnings.length = 0;
  const unreachableService = new TurnstileService({
    verifyUrl: 'https://turnstile.test/siteverify',
    fetchImpl: async () => { throw new Error('network down'); },
  });
  const unreachable = await unreachableService.verify({ secret: 'secret', token: 'token' });
  assert.equal(unreachable.success, false);
  assert.equal(unreachable.errorCode, 'unreachable');
  assert.equal(warnings.at(-1)[0], 'Turnstile verification failed');

  const timeoutService = new TurnstileService({
    verifyUrl: 'https://turnstile.test/siteverify',
    fetchImpl: (url, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      });
    }),
  });
  const timeout = await timeoutService.verify({ secret: 'secret', token: 'token', timeoutMs: 5 });
  assert.equal(timeout.success, false);
  assert.equal(timeout.errorCode, 'timeout');
  assert.equal(warnings.at(-1)[0], 'Turnstile verification failed');
});

test('Turnstile lee TURNSTILE_VERIFY_URL del env en cada verificación', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    return jsonResponse({ success: true, hostname: 'app.example', action: 'register' });
  };
  const service = new TurnstileService({ fetchImpl });

  configureFoundation({
    env: { TURNSTILE_VERIFY_URL: 'https://first.test/siteverify' },
    logger: { info() {}, warn() {}, error() {}, debug() {} },
  });
  await service.verify({ secret: 'secret', token: 'token', action: 'register' });

  configureFoundation({
    env: { TURNSTILE_VERIFY_URL: '' },
    logger: { info() {}, warn() {}, error() {}, debug() {} },
  });
  await service.verify({ secret: 'secret', token: 'token', action: 'register' });

  assert.deepEqual(seen, [
    'https://first.test/siteverify',
    'https://challenges.cloudflare.com/turnstile/v0/siteverify',
  ]);
});
