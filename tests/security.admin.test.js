'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { resolveCountryDecision } = require('../src/modules/foundation/security/security.utils');
const { mergeConfig } = require('../src/modules/foundation/security/security.config');
const {
  normalizeCountryCode,
  countryName,
  countryCatalog,
} = require('../src/modules/foundation/security/security.countries');
const {
  buildOverrides,
  mergeOverrides,
} = require('../src/modules/foundation/security/security-settings/security-settings.service');

const baseConfig = {
  enabled: true,
  geoEnabled: true,
  geoMode: 'allowlist',
  geoUnknownAction: 'reject',
  allowedCountries: ['CO'],
  captchaRequired: false,
  turnstile: { secret: '' },
  rateLimit: { ip: 5, email: 3, subnet: 20, windowMs: 3600000 },
  auditRetentionDays: 180,
  countryRules: new Map(),
};

test('pais con regla explicita manda sobre el modo global', () => {
  const config = { ...baseConfig, countryRules: new Map([['CO', 'allow'], ['RU', 'block']]) };
  assert.equal(resolveCountryDecision(config, 'CO'), 'allow');
  assert.equal(resolveCountryDecision(config, 'RU'), 'reject');
});

test('sin regla configurada usa la lista del entorno', () => {
  assert.equal(resolveCountryDecision(baseConfig, 'CO'), 'allow');
  assert.equal(resolveCountryDecision(baseConfig, 'US'), 'reject');
});

test('con reglas configuradas aplica el modo global', () => {
  const allowlist = { ...baseConfig, countryRules: new Map([['CO', 'allow']]) };
  assert.equal(resolveCountryDecision(allowlist, 'US'), 'reject');

  const blocklist = { ...allowlist, geoMode: 'blocklist' };
  assert.equal(resolveCountryDecision(blocklist, 'US'), 'allow');
});

test('pais desconocido respeta geoUnknownAction', () => {
  assert.equal(resolveCountryDecision(baseConfig, null), 'reject');
  assert.equal(resolveCountryDecision({ ...baseConfig, geoUnknownAction: 'allow' }, null), 'allow');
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

test('los overrides del panel se mezclan sobre el entorno', () => {
  const merged = mergeConfig(
    baseConfig,
    {
      registrationEnabled: false,
      captchaRequired: true,
      geo: { mode: 'blocklist' },
      rateLimit: { ip: 9 },
      auditRetentionDays: 30,
    },
    new Map([['CO', 'allow']]),
  );

  assert.equal(merged.enabled, false);
  assert.equal(merged.captchaRequired, false);
  assert.equal(merged.geoMode, 'blocklist');
  assert.equal(merged.rateLimit.ip, 9);
  assert.equal(merged.rateLimit.email, 3);
  assert.equal(merged.auditRetentionDays, 30);
  assert.equal(merged.countryRules.get('CO'), 'allow');
});

test('el captcha solo se exige si hay secreto configurado', () => {
  const merged = mergeConfig(
    { ...baseConfig, turnstile: { secret: 'secret' } },
    { captchaRequired: true },
  );
  assert.equal(merged.captchaRequired, true);
});

test('los cambios parciales conservan los overrides previos', () => {
  const first = mergeOverrides({}, buildOverrides({ rateLimitIp: 7, geoMode: 'blocklist' }));
  const second = mergeOverrides(first, buildOverrides({ auditRetentionDays: 45 }));
  assert.deepEqual(second, {
    rateLimit: { ip: 7 },
    geo: { mode: 'blocklist' },
    auditRetentionDays: 45,
  });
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
