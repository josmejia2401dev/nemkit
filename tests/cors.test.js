'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createCorsMiddleware } = require('../src/packages/http/middlewares/cors');

function invoke(middleware, req) {
  const headers = {};
  const res = {
    statusCode: 200,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
      return this;
    },
    sendStatus(code) {
      this.statusCode = code;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    },
  };
  let nextCalled = false;
  middleware(req, res, () => { nextCalled = true; });
  return { res, headers, nextCalled };
}

test('el preflight CORS permite X-CSRF-Token y credenciales para orígenes configurados', () => {
  const middleware = createCorsMiddleware({
    origins: ['https://app.example.com', 'http://localhost:4300'],
  });
  const { res, headers, nextCalled } = invoke(middleware, {
    method: 'OPTIONS',
    headers: {
      origin: 'http://localhost:4300',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'x-csrf-token, authorization, content-type',
    },
  });

  assert.equal(res.statusCode, 204);
  assert.equal(nextCalled, false);
  assert.equal(headers['access-control-allow-origin'], 'http://localhost:4300');
  assert.equal(headers['access-control-allow-credentials'], 'true');
  const allowed = headers['access-control-allow-headers'].toLowerCase().split(',').map((h) => h.trim());
  for (const header of ['x-csrf-token', 'x-audience', 'authorization', 'content-type', 'api-key']) {
    assert.ok(allowed.includes(header), `falta ${header} en Access-Control-Allow-Headers`);
  }
});

test('el preflight rechaza orígenes no configurados sin cabeceras CORS', () => {
  const middleware = createCorsMiddleware({ origins: ['https://app.example.com'] });
  const { res, headers } = invoke(middleware, {
    method: 'OPTIONS',
    headers: { origin: 'https://evil.example.com' },
  });

  assert.equal(res.statusCode, 204);
  assert.equal(headers['access-control-allow-origin'], undefined);
  assert.equal(headers['access-control-allow-headers'], undefined);
});
