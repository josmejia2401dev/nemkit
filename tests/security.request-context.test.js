'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { resolveClientIp } = require('../src/modules/foundation/security/request-context');
const { isPublicIp, isTrustedProxy } = require('../src/modules/security/ip');

const request = (headers, ip = '172.17.0.1') => ({
  headers,
  ip,
  socket: { remoteAddress: ip },
});

function withEnv(vars, run) {
  const previous = {};
  for (const [key, value] of Object.entries(vars)) {
    previous[key] = process.env[key];
    process.env[key] = value;
  }
  try {
    return run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('distingue IP publica de rangos privados y reservados', () => {
  assert.equal(isPublicIp('190.85.1.2'), true);
  assert.equal(isPublicIp('2806:1080::1'), true);
  assert.equal(isPublicIp('10.0.0.5'), false);
  assert.equal(isPublicIp('172.17.0.1'), false);
  assert.equal(isPublicIp('192.168.1.10'), false);
  assert.equal(isPublicIp('100.64.3.4'), false);
  assert.equal(isPublicIp('127.0.0.1'), false);
  assert.equal(isPublicIp('::1'), false);
  assert.equal(isPublicIp('fe80::1'), false);
  assert.equal(isPublicIp('::ffff:190.85.1.2'), true);
  assert.equal(isPublicIp('no-es-ip'), false);
});

test('los saltos privados son proxies de confianza', () => {
  assert.equal(isTrustedProxy('172.17.0.1'), true);
  assert.equal(isTrustedProxy('::ffff:172.17.0.1'), true);
  assert.equal(isTrustedProxy('190.85.1.2'), false);
  assert.equal(isTrustedProxy('basura'), false);
});

test('sin confiar en el proxy usa la IP de Express', () => {
  withEnv({ SECURITY_TRUST_PROXY: 'false' }, () => {
    const req = request({ 'x-forwarded-for': '190.85.1.2' }, '172.17.0.1');
    assert.equal(resolveClientIp(req), '172.17.0.1');
  });
});

test('con trust proxy toma el primer salto publico desde la derecha', () => {
  withEnv({ SECURITY_TRUST_PROXY: 'true' }, () => {
    const req = request({ 'x-forwarded-for': '1.2.3.4, 190.85.1.2' });
    assert.equal(resolveClientIp(req), '190.85.1.2');
  });
});

test('descarta saltos privados y entradas vacias al final', () => {
  withEnv({ SECURITY_TRUST_PROXY: 'true' }, () => {
    assert.equal(
      resolveClientIp(request({ 'x-forwarded-for': '190.85.1.2, 172.18.0.1' })),
      '190.85.1.2',
    );
    assert.equal(
      resolveClientIp(request({ 'x-forwarded-for': '190.85.1.2, ' })),
      '190.85.1.2',
    );
  });
});

test('ignora IPs publicas inyectadas por el cliente a la izquierda', () => {
  withEnv({ SECURITY_TRUST_PROXY: 'true' }, () => {
    const req = request({ 'x-forwarded-for': '190.85.9.9, 181.49.1.1, 172.17.0.1' });
    assert.equal(resolveClientIp(req), '181.49.1.1');
  });
});

test('sin saltos publicos cae a la IP de Express', () => {
  withEnv({ SECURITY_TRUST_PROXY: 'true' }, () => {
    assert.equal(
      resolveClientIp(request({ 'x-forwarded-for': '10.0.0.1, 172.17.0.1' })),
      '172.17.0.1',
    );
  });
});

test('no confia en cabeceras de borde si no estan habilitadas', () => {
  withEnv({ SECURITY_TRUST_EDGE_HEADERS: 'false', SECURITY_TRUST_PROXY: 'false' }, () => {
    const req = request({ 'cf-connecting-ip': '190.85.1.2' }, '172.17.0.1');
    assert.equal(resolveClientIp(req), '172.17.0.1');
  });
});
