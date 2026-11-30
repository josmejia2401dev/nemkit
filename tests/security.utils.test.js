'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeIp,
  normalizeIpBlock,
  ipMatchesCidr,
  subnetKey,
  isDisposableEmail,
  normalizeDomain,
} = require('../src/modules/foundation/security/security.utils');
const { RateLimitService } = require('../src/modules/foundation/security/rate-limit.service');

test('normaliza IPv4 e IPv6 mapeada', () => {
  assert.equal(normalizeIp(' 190.85.1.2 '), '190.85.1.2');
  assert.equal(normalizeIp('::ffff:190.85.1.2'), '190.85.1.2');
  assert.equal(normalizeIp('[::1]'), '0:0:0:0:0:0:0:1');
  assert.equal(normalizeIp('not-an-ip'), null);
});

test('valida y normaliza bloqueos IP/CIDR', () => {
  assert.deepEqual(normalizeIpBlock('190.85.1.2', 'ip'), { value: '190.85.1.2', kind: 'ip' });
  assert.deepEqual(normalizeIpBlock('190.85.0.0/24', 'cidr'), { value: '190.85.0.0/24', kind: 'cidr' });
  assert.ok(normalizeIpBlock('190.85.0.0/99', 'cidr').error);
  assert.ok(normalizeIpBlock('190.85.0.0/24', 'ip').error);
});

test('resuelve coincidencias CIDR IPv4 e IPv6', () => {
  assert.equal(ipMatchesCidr('190.85.1.2', '190.85.0.0/16'), true);
  assert.equal(ipMatchesCidr('191.85.1.2', '190.85.0.0/16'), false);
  assert.equal(ipMatchesCidr('2001:db8::1', '2001:db8::/32'), true);
  assert.equal(ipMatchesCidr('2001:db9::1', '2001:db8::/32'), false);
});

test('calcula subredes de rate limit', () => {
  assert.equal(subnetKey('190.85.1.2'), '190.85.1.0/24');
  assert.equal(subnetKey('190.85.2.9'), '190.85.2.0/24');
  assert.match(subnetKey('2001:db8::1'), /\/64$/);
});

test('detecta dominios desechables y normaliza dominios', () => {
  assert.equal(isDisposableEmail('alguien@mailinator.com'), true);
  assert.equal(isDisposableEmail('alguien@sub.mailinator.com'), true);
  assert.equal(isDisposableEmail('alguien@empresa.com'), false);
  assert.equal(normalizeDomain('  https://WWW.Empresa.com/ruta  '), 'empresa.com');
});

test('rate limiter permite hasta el límite y bloquea el exceso', () => {
  const limiter = new RateLimitService();
  const options = { limit: 2, windowMs: 60_000 };
  assert.equal(limiter.hit('k', options).allowed, true);
  assert.equal(limiter.hit('k', options).allowed, true);
  const blocked = limiter.hit('k', options);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);
  assert.equal(limiter.hit('otra', options).allowed, true);
});
