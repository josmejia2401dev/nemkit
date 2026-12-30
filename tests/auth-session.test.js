'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { configureFoundation } = require('../src/modules/foundation/context');
const {
  readCookie,
  getSessionCookieConfig,
  setSessionCookies,
  clearSessionCookies,
  readRefreshToken,
  assertCsrf,
} = require('../src/modules/foundation/auth-session/session-cookies');
const { refreshSchema: usersRefreshSchema } = require('../src/modules/foundation/auth-users/auth-users.validator');
const { refreshSchema: employeesRefreshSchema } = require('../src/modules/foundation/auth-employees/auth-employees.validator');

const silentLogger = { info() {}, warn() {}, error() {}, debug() {} };

function configure(env = {}) {
  configureFoundation({
    env: { NODE_ENV: 'development', ...env },
    logger: silentLogger,
  });
}

/** Mock de response con la serialización real de res.cookie/clearCookie de Express. */
function createCookieResponse() {
  const headers = {};
  const res = Object.create(express.response);
  res.req = {};
  res.append = (name, value) => {
    const key = name.toLowerCase();
    if (!headers[key]) headers[key] = [];
    headers[key].push(value);
    return res;
  };
  return { res, headers };
}

test('setSessionCookies serializa refresh HttpOnly y CSRF legible con defaults de desarrollo', () => {
  configure({ NODE_ENV: 'development' });
  const { res, headers } = createCookieResponse();

  const result = setSessionCookies(res, { refreshToken: 'refresh-token-value' });
  assert.match(result.csrfToken, /^[a-f0-9]+$/);
  assert.equal(result.refreshCookieName, 'nk_refresh');
  assert.equal(result.csrfCookieName, 'nk_csrf');

  const cookies = headers['set-cookie'];
  assert.equal(cookies.length, 2);
  const [refreshCookie, csrfCookie] = cookies;

  assert.match(refreshCookie, /^nk_refresh=refresh-token-value;/);
  assert.match(refreshCookie, /HttpOnly/);
  assert.match(refreshCookie, /SameSite=Lax/);
  assert.match(refreshCookie, /Path=\//);
  assert.match(refreshCookie, /Max-Age=604800/);
  assert.doesNotMatch(refreshCookie, /Secure/);

  assert.match(csrfCookie, new RegExp(`^nk_csrf=${result.csrfToken};`));
  assert.doesNotMatch(csrfCookie, /HttpOnly/);
  assert.match(csrfCookie, /SameSite=Lax/);
  assert.match(csrfCookie, /Path=\//);
  assert.match(csrfCookie, /Max-Age=604800/);
  assert.doesNotMatch(csrfCookie, /Secure/);
});

test('en produccion usa SameSite=None/Secure y respeta dominio, path y maxAge', () => {
  configure({
    NODE_ENV: 'production',
    AUTH_COOKIE_DOMAIN: 'api.example.com',
    AUTH_COOKIE_PATH: '/auth',
    AUTH_COOKIE_MAX_AGE_MS: '3600000',
  });
  const { res, headers } = createCookieResponse();

  setSessionCookies(res, { refreshToken: 'r' });
  const [refreshCookie, csrfCookie] = headers['set-cookie'];

  for (const cookie of [refreshCookie, csrfCookie]) {
    assert.match(cookie, /Secure/);
    assert.match(cookie, /SameSite=None/);
    assert.match(cookie, /Domain=api\.example\.com/);
    assert.match(cookie, /Path=\/auth/);
    assert.match(cookie, /Max-Age=3600/);
  }
  assert.match(refreshCookie, /HttpOnly/);
  assert.doesNotMatch(csrfCookie, /HttpOnly/);
});

test('clearSessionCookies expira ambas cookies con los mismos atributos', () => {
  configure({
    NODE_ENV: 'production',
    AUTH_COOKIE_DOMAIN: 'example.com',
    AUTH_COOKIE_PATH: '/',
  });
  const { res, headers } = createCookieResponse();

  clearSessionCookies(res);
  const cookies = headers['set-cookie'];
  assert.equal(cookies.length, 2);

  for (const cookie of cookies) {
    assert.match(cookie, /^nk_(refresh|csrf)=;/);
    assert.match(cookie, /Domain=example\.com/);
    assert.match(cookie, /Path=\//);
    assert.match(cookie, /Secure/);
    assert.match(cookie, /SameSite=None/);
  }
  assert.match(cookies[0], /HttpOnly/);
  assert.doesNotMatch(cookies[1], /HttpOnly/);
});

test('lee cookies del header y prioriza el refresh token del body sobre la cookie', () => {
  configure({ NODE_ENV: 'development' });

  const req = { headers: { cookie: 'foo=bar; nk_refresh=token-1; nk_csrf=csrf%2Dvalue' } };
  assert.equal(readCookie(req, 'nk_refresh'), 'token-1');
  assert.equal(readCookie(req, 'nk_csrf'), 'csrf-value');
  assert.equal(readCookie(req, 'inexistente'), null);
  assert.equal(readRefreshToken(req), 'token-1');
  assert.equal(readRefreshToken({ headers: { cookie: 'nk_refresh=cookie-token' }, body: { refreshToken: ' body-token ' } }), 'body-token');
  assert.equal(readRefreshToken({ headers: { cookie: 'foo=bar' } }), null);
  assert.equal(readRefreshToken({ headers: {} }), null);
});

test('assertCsrf aplica doble submit solo cuando la petición usa la cookie de refresh', () => {
  configure({ NODE_ENV: 'development' });

  assert.doesNotThrow(() => assertCsrf({
    headers: { cookie: 'nk_refresh=r; nk_csrf=csrf-value', 'x-csrf-token': 'csrf-value' },
  }, { usedCookie: true }));
  // Clientes Bearer o refresh por body no exigen CSRF.
  assert.doesNotThrow(() => assertCsrf({ headers: { cookie: 'nk_refresh=r; nk_csrf=csrf-value' } }));
  assert.doesNotThrow(() => assertCsrf({ headers: {} }));
  assert.throws(
    () => assertCsrf({ headers: {} }, { usedCookie: true }),
    (error) => error.statusCode === 403 && error.code === 'CSRF_INVALID',
  );

  const cases = [
    { headers: { cookie: 'nk_refresh=r; nk_csrf=csrf-value' } },
    { headers: { cookie: 'nk_refresh=r; nk_csrf=csrf-value', 'x-csrf-token': 'other' } },
    { headers: { cookie: 'nk_refresh=r; nk_csrf=csrf-value', 'x-csrf-token': 'csrf-value-longer' } },
    { headers: { cookie: 'nk_refresh=r', 'x-csrf-token': 'csrf-value' } },
  ];
  for (const req of cases) {
    assert.throws(
      () => assertCsrf(req, { usedCookie: true }),
      (error) => error.statusCode === 403 && error.code === 'CSRF_INVALID',
    );
  }
});

test('refreshSchema acepta body vacio y mantiene validacion de tipo y longitud', () => {
  for (const schema of [usersRefreshSchema, employeesRefreshSchema]) {
    const empty = schema.check({});
    assert.equal(empty.errorResponse, null);
    assert.equal(empty.sanitized.refreshToken, undefined);

    const withToken = schema.check({ refreshToken: '  token  ' });
    assert.equal(withToken.errorResponse, null);
    assert.equal(withToken.sanitized.refreshToken, 'token');

    const tooLong = schema.check({ refreshToken: 'x'.repeat(4097) });
    assert.ok(tooLong.errorResponse);
    assert.ok(tooLong.errorResponse.errors.some((error) => error.field === 'refreshToken'));

    const wrongType = schema.check({ refreshToken: 123 });
    assert.ok(wrongType.errorResponse);
  }
});
