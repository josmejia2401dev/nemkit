'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { resolveCountryDecision } = require('../src/modules/foundation/security/shared/security.utils');
const { getSecurityConfig } = require('../src/modules/foundation/security/config/security.config');
const { DEFAULT_ALLOWED_COUNTRIES } = require('../src/modules/foundation/security/security-country/security-country.defaults');
const {
  normalizeCountryCode,
  countryName,
  countryCatalog,
} = require('../src/modules/foundation/security/security-country/security-country.catalog');

test('la lista blanca permite solo los paises configurados', () => {
  const allowed = new Set(['CO', 'MX']);
  assert.equal(resolveCountryDecision(allowed, 'CO'), 'allow');
  assert.equal(resolveCountryDecision(allowed, 'mx'), 'allow');
  assert.equal(resolveCountryDecision(allowed, 'US'), 'reject');
});

test('un pais desconocido o sin regla se rechaza', () => {
  const allowed = new Set(['CO']);
  assert.equal(resolveCountryDecision(allowed, null), 'reject');
  assert.equal(resolveCountryDecision(allowed, ''), 'reject');
  assert.equal(resolveCountryDecision(allowed, 'US'), 'reject');
});

test('acepta la lista como arreglo ademas de Set', () => {
  assert.equal(resolveCountryDecision(['CO'], 'CO'), 'allow');
  assert.equal(resolveCountryDecision(['CO'], 'US'), 'reject');
});

test('una lista vacia rechaza todos los paises', () => {
  const allowed = new Set();
  assert.equal(resolveCountryDecision(allowed, 'CO'), 'reject');
});

test('el default del codigo queda como respaldo', () => {
  assert.deepEqual([...DEFAULT_ALLOWED_COUNTRIES], ['CO']);
});

test('la configuracion base no tiene interruptores ni limites', () => {
  const config = getSecurityConfig();
  assert.equal(config.enabled, undefined);
  assert.equal(config.captchaRequired, undefined);
  assert.equal(config.rateLimit, undefined);
  assert.equal(config.auditRetentionDays, undefined);
  assert.ok(config.turnstile);
  assert.ok(config.allowedCountries instanceof Set);
});

test('normaliza codigos ISO y resuelve nombre', () => {
  assert.equal(normalizeCountryCode('co'), 'CO');
  assert.equal(normalizeCountryCode('UK'), 'GB');
  assert.equal(normalizeCountryCode('QQ'), '');
  assert.equal(normalizeCountryCode(''), '');
  assert.equal(countryName('CO'), 'Colombia');
  assert.equal(countryName('QQ'), '');
});

test('el catalogo no incluye codigos sin nombre', () => {
  const catalog = countryCatalog();
  assert.ok(catalog.length > 200);
  assert.ok(catalog.every((item) => item.code.length === 2 && item.name));
  assert.ok(catalog.some((item) => item.code === 'CO' && item.name === 'Colombia'));
});

test('las excepciones anulan bloqueos por correo, dominio, IP y rango', async () => {
  const { SecurityExceptionService } = require('../src/modules/foundation/security/security-exceptions/security-exceptions.service');
  const service = new SecurityExceptionService();
  service.repository.activeEntries = async () => ([
    { kind: 'domain', value: 'empresa.com' },
    { kind: 'email', value: 'jefe@otra.com' },
    { kind: 'ip', value: '190.85.1.2' },
    { kind: 'cidr', value: '200.10.0.0/16' },
  ]);

  assert.equal((await service.findMatch({ email: 'soporte@empresa.com' })).value, 'empresa.com');
  assert.equal((await service.findMatch({ email: 'jefe@otra.com' })).value, 'jefe@otra.com');
  assert.equal((await service.findMatch({ email: 'x@y.com', ip: '190.85.1.2' })).value, '190.85.1.2');
  assert.equal((await service.findMatch({ email: 'x@y.com', ip: '200.10.55.7' })).value, '200.10.0.0/16');
  assert.equal(await service.findMatch({ email: 'x@y.com', ip: '8.8.8.8' }), null);
});
