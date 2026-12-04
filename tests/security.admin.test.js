'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { resolveCountryDecision } = require('../src/modules/foundation/security/security.utils');
const { mergeConfig, getSecurityConfig } = require('../src/modules/foundation/security/security.config');
const { DEFAULT_ALLOWED_COUNTRIES } = require('../src/modules/foundation/security/security.defaults');
const {
  normalizeCountryCode,
  countryName,
  countryCatalog,
} = require('../src/modules/foundation/security/security.countries');
const {
  buildOverrides,
  mergeOverrides,
  presentConfig,
} = require('../src/modules/foundation/security/security-settings/security-settings.service');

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
  const merged = mergeConfig(getSecurityConfig(), {}, new Set());
  assert.equal(merged.allowedCountries.size, 0);
  assert.equal(resolveCountryDecision(merged.allowedCountries, 'CO'), 'reject');
});

test('el default del codigo queda como respaldo', () => {
  assert.deepEqual([...DEFAULT_ALLOWED_COUNTRIES], ['CO']);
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

test('los overrides del panel se mezclan sobre los defaults del codigo', () => {
  const merged = mergeConfig(
    getSecurityConfig(),
    {
      registrationEnabled: false,
      captchaRequired: true,
      rateLimit: { ip: 9 },
      auditRetentionDays: 30,
    },
    new Set(['CO', 'MX']),
  );

  assert.equal(merged.enabled, false);
  assert.equal(merged.captchaRequired, false);
  assert.equal(merged.rateLimit.ip, 9);
  assert.equal(merged.rateLimit.email, 3);
  assert.equal(merged.auditRetentionDays, 30);
  assert.deepEqual([...merged.allowedCountries], ['CO', 'MX']);
});

test('el captcha solo se exige si hay secreto configurado', () => {
  const merged = mergeConfig(
    { ...getSecurityConfig(), turnstile: { secret: 'secret' } },
    { captchaRequired: true },
  );
  assert.equal(merged.captchaRequired, true);
});

test('los cambios parciales conservan los overrides previos', () => {
  const first = mergeOverrides({}, buildOverrides({ rateLimitIp: 7 }));
  const second = mergeOverrides(first, buildOverrides({ auditRetentionDays: 45 }));
  assert.deepEqual(second, {
    rateLimit: { ip: 7 },
    auditRetentionDays: 45,
  });
});

test('el panel presenta la lista de paises permitidos sin datos heredados', () => {
  const presented = presentConfig({
    ...getSecurityConfig(),
    allowedCountries: new Set(['CO', 'MX']),
  });
  assert.deepEqual(presented.allowedCountries, ['CO', 'MX']);
  assert.equal(presented.allowedCountryCount, 2);
  assert.equal(presented.geoEnabled, undefined);
  assert.equal(presented.geoMode, undefined);
});

test('las excepciones anulan bloqueos por correo, dominio, IP y rango', async () => {
  const { SecurityExceptionService } = require('../src/modules/foundation/security/security-exceptions/security-exception.service');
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
