'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { configureFoundation } = require('../src/modules/foundation/context');
const { validatePassword } = require('../src/modules/foundation/security/password-policy');
const { createRateLimiter } = require('../src/modules/foundation/security/password-reset-security');

const silentLogger = { info() {}, warn() {}, error() {}, debug() {} };

test('validatePassword exige longitud, letra y número', () => {
  assert.match(validatePassword('corta1'), /at least 10/);
  assert.match(validatePassword('sololetraslargas'), /letter and one number/);
  assert.match(validatePassword('1234567890'), /letter and one number/);
  assert.equal(validatePassword('ClaveSegura2026'), null);
});

test('validatePassword rechaza contraseñas comunes y derivadas del usuario', () => {
  assert.match(validatePassword('Password123'), /too common/);
  assert.match(validatePassword('juanperez2026', { email: 'juanperez@correo.com' }), /email or name/);
  assert.match(validatePassword('miNombre2026', { fullName: 'miNombre Apellido' }), /email or name/);
  assert.equal(
    validatePassword('ClaveDistinta2026', { email: 'otro@correo.com', fullName: 'Ana Gómez' }),
    null,
  );
});

test('createRateLimiter aplica ventana deslizante y se limpia con el tiempo', () => {
  let now = 1_000;
  const limiter = createRateLimiter({ windowMs: 1_000, max: 2, now: () => now });

  assert.equal(limiter.consume('a').allowed, true);
  assert.equal(limiter.consume('a').allowed, true);
  const blocked = limiter.consume('a');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.retryAfterMs, 1_000);

  now += 1_001;
  assert.equal(limiter.consume('a').allowed, true);
});

test('cookies de sesión: HttpOnly en refresh, CSRF legible y flags según entorno', () => {
  configureFoundation({ env: { NODE_ENV: 'production' }, logger: silentLogger });
  const {
    getSessionCookieConfig,
    setSessionCookies,
    clearSessionCookies,
    readCookie,
    readRefreshToken,
    assertCsrf,
  } = require('../src/modules/foundation/auth-session/session-cookies');

  const config = getSessionCookieConfig();
  assert.equal(config.refreshCookieName, 'nk_refresh');
  assert.equal(config.csrfCookieName, 'nk_csrf');
  assert.equal(config.sameSite, 'none');
  assert.equal(config.secure, true);

  const cookies = [];
  const res = {
    cookie(name, value, options) { cookies.push({ name, value, options }); },
    clearCookie(name, options) { cookies.push({ name, options, cleared: true }); },
  };

  setSessionCookies(res, { refreshToken: 'refresh-token', csrfToken: 'csrf-token' });
  const refresh = cookies.find((c) => c.name === 'nk_refresh');
  const csrf = cookies.find((c) => c.name === 'nk_csrf');
  assert.equal(refresh.options.httpOnly, true);
  assert.equal(refresh.options.secure, true);
  assert.equal(refresh.options.sameSite, 'none');
  assert.equal(csrf.options.httpOnly, false);

  cookies.length = 0;
  clearSessionCookies(res);
  assert.equal(cookies.length, 2);
  assert.ok(cookies.every((c) => c.cleared === true));

  const req = {
    headers: { cookie: 'nk_refresh=refresh-token; nk_csrf=csrf-token' },
    body: {},
  };
  assert.equal(readCookie(req, 'nk_refresh'), 'refresh-token');
  assert.equal(readRefreshToken(req), 'refresh-token');

  const bodyReq = {
    headers: { cookie: 'nk_refresh=refresh-token' },
    body: { refreshToken: 'body-token' },
  };
  assert.equal(readRefreshToken(bodyReq), 'body-token');

  const csrfReq = {
    headers: { cookie: 'nk_csrf=csrf-token', 'x-csrf-token': 'csrf-token' },
  };
  assert.equal(assertCsrf(csrfReq, { usedCookie: true }), true);
  assert.throws(
    () => assertCsrf({ headers: { cookie: 'nk_csrf=csrf-token', 'x-csrf-token': 'otro' } }, { usedCookie: true }),
    (error) => error.statusCode === 403 && error.code === 'CSRF_INVALID',
  );
  assert.throws(
    () => assertCsrf({ headers: { cookie: 'nk_csrf=csrf-token' } }, { usedCookie: true }),
    (error) => error.code === 'CSRF_INVALID',
  );
  assert.equal(assertCsrf({}, { usedCookie: false }), true);
});

test('cookies de sesión: en desarrollo usa SameSite Lax sin Secure por defecto', () => {
  configureFoundation({ env: { NODE_ENV: 'development' }, logger: silentLogger });
  const { getSessionCookieConfig } = require('../src/modules/foundation/auth-session/session-cookies');
  const config = getSessionCookieConfig();
  assert.equal(config.sameSite, 'lax');
  assert.equal(config.secure, false);
});
