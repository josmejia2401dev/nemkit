'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { configureFoundation } = require('../src/modules/foundation/context');
const { normalizeAlpha2, resolveCountryDecision } = require('../src/modules/foundation/security/shared/security.utils');

const warnings = [];
const observations = [];

configureFoundation({
  env: {
    TURNSTILE_SECRET_KEY: 'test-secret',
  },
  logger: {
    info() {},
    warn(...args) { warnings.push(args); },
    error() {},
    debug() {},
  },
});

const { SecurityCountryRepository } = require('../src/modules/foundation/security/security-country/security-country.repository');
const { securityExceptionService } = require('../src/modules/foundation/security/security-exceptions/security-exceptions.service');
const { blockedIpService } = require('../src/modules/foundation/security/blocked-ips/blocked-ips.service');
const { blockedEmailService } = require('../src/modules/foundation/security/blocked-emails/blocked-emails.service');
const { turnstileService } = require('../src/modules/foundation/security/guards/turnstile.service');
const { registrationAuditService } = require('../src/modules/foundation/security/registration-audit/registration-audit.service');
const { geoIpService } = require('../src/modules/foundation/security/geo-ips/geo-ips.service');
const { registrationSecurity } = require('../src/modules/foundation/security/guards/registration-security.service');
const { invalidateSecurityConfig } = require('../src/modules/foundation/security/config/security.config');
const GeoIp = require('../src/modules/foundation/security/geo-ips/geo-ips.model');
const { GeoIpService } = require('../src/modules/foundation/security/geo-ips/geo-ips.service');

const original = {
  activeCodes: SecurityCountryRepository.prototype.activeCodes,
  findMatch: securityExceptionService.findMatch,
  blockedIp: blockedIpService.findBlocking,
  blockedEmail: blockedEmailService.findBlocking,
  turnstile: turnstileService.verify,
  audit: registrationAuditService.record,
  observation: geoIpService.record,
};

test.before(() => {
  SecurityCountryRepository.prototype.activeCodes = async () => ['CO'];
  securityExceptionService.findMatch = async () => null;
  blockedIpService.findBlocking = async () => null;
  blockedEmailService.findBlocking = async () => null;
  turnstileService.verify = async () => ({ success: true, errorCode: null });
  registrationAuditService.record = async () => ({});
  geoIpService.record = async (attempt, result) => {
    observations.push({ attempt, result });
    return {};
  };
  invalidateSecurityConfig();
});

test.after(() => {
  SecurityCountryRepository.prototype.activeCodes = original.activeCodes;
  securityExceptionService.findMatch = original.findMatch;
  blockedIpService.findBlocking = original.blockedIp;
  blockedEmailService.findBlocking = original.blockedEmail;
  turnstileService.verify = original.turnstile;
  registrationAuditService.record = original.audit;
  geoIpService.record = original.observation;
});

test('normaliza códigos ISO y decide contra la lista permitida', () => {
  assert.equal(normalizeAlpha2(' co '), 'CO');
  assert.equal(normalizeAlpha2('xx'), 'XX');
  assert.equal(normalizeAlpha2('COL'), null);
  assert.equal(normalizeAlpha2(''), null);
  assert.equal(normalizeAlpha2(null), null);

  assert.equal(resolveCountryDecision(['CO'], 'co'), 'allow');
  assert.equal(resolveCountryDecision(new Set(['CO']), 'VE'), 'reject');
  assert.equal(resolveCountryDecision(['CO'], null), 'reject');
});

test('el registro exige país permitido y guarda la observación', async () => {
  observations.length = 0;

  await assert.rejects(
    () => registrationSecurity.assertAllowed({
      email: 'new@example.com',
      ip: '1.2.3.4',
      eventType: 'registration',
      requestPath: '/foundation/auth/users/register',
      turnstileToken: 'token',
      country: 'VE',
      countrySource: 'browser-locale',
      locale: 'es-VE',
      timezone: 'America/Caracas',
    }),
    (error) => error.statusCode === 403 && error.code === 'COUNTRY_NOT_ALLOWED',
  );
  assert.equal(observations.at(-1).attempt.country, 'VE');
  assert.equal(observations.at(-1).result.decision, 'rejected');

  await assert.rejects(
    () => registrationSecurity.assertAllowed({
      email: 'new@example.com',
      ip: '1.2.3.4',
      eventType: 'registration',
      requestPath: '/foundation/auth/users/register',
      turnstileToken: 'token',
      timezone: 'America/Bogota',
    }),
    (error) => error.statusCode === 403 && error.code === 'COUNTRY_UNKNOWN',
  );

  const attempt = await registrationSecurity.assertAllowed({
    email: 'new@example.com',
    ip: '1.2.3.4',
    eventType: 'registration',
    requestPath: '/foundation/auth/users/register',
    turnstileToken: 'token',
    country: 'co',
    countrySource: 'browser-geolocation',
    region: 'Cundinamarca',
    locale: 'es-CO',
    timezone: 'America/Bogota',
  });
  assert.equal(attempt.country, 'CO');
  assert.equal(attempt.countrySource, 'browser-geolocation');
  assert.equal(attempt.region, 'Cundinamarca');
  assert.equal(attempt.locale, 'es-CO');
  assert.equal(attempt.timezone, 'America/Bogota');
});

test('login y recuperación aceptan país opcional sin bloquear por lista', async () => {
  for (const eventType of ['login', 'password_reset']) {
    const attempt = await registrationSecurity.assertAllowed({
      email: 'user@example.com',
      ip: '1.2.3.4',
      eventType,
      requestPath: eventType === 'login'
        ? '/foundation/auth/users/login'
        : '/foundation/auth/users/forgot-password',
      turnstileToken: 'token',
      country: 'VE',
      countrySource: 'browser-locale',
      locale: 'es-VE',
      timezone: 'America/Caracas',
    });
    assert.equal(attempt.country, 'VE', `${eventType} conserva país como telemetría`);
    assert.equal(attempt.countrySource, 'browser-locale');

    const withoutCountry = await registrationSecurity.assertAllowed({
      email: 'user@example.com',
      ip: '1.2.3.5',
      eventType,
      requestPath: eventType === 'login'
        ? '/foundation/auth/users/login'
        : '/foundation/auth/users/forgot-password',
      turnstileToken: 'token',
    });
    assert.equal(withoutCountry.country, null);
    assert.equal(withoutCountry.countrySource, null);
  }
});

test('el índice geo-ip tiene un documento único por IP y no define TTL', () => {
  const indexes = GeoIp.schema.indexes();
  const ipIndex = indexes.find(([spec]) => spec.ip === 1 && Object.keys(spec).length === 1);
  assert.ok(ipIndex, 'índice por ip');
  assert.equal(ipIndex[1].unique, true, 'la IP debe ser única');
  assert.equal(
    indexes.some(([, options]) => options && options.expireAfterSeconds !== undefined),
    false,
    'el índice por IP no debe tener TTL',
  );
  assert.ok(indexes.some(([spec]) => spec.country === 1 && spec.lastSeenAt === -1));
  assert.ok(indexes.some(([spec]) => spec.lastSeenAt === -1));
});

test('GeoIpService normaliza los campos del evento antes de actualizar el índice', async () => {
  const saved = [];
  const service = new GeoIpService({
    async recordEvent(data) {
      saved.push(data);
      return data;
    },
  });

  await service.record({
    ip: '181.79.1.2',
    subnet: '181.79.1.0/24',
    country: 've',
    countrySource: 'browser-timezone',
    region: 'Distrito Capital',
    locale: 'es-VE',
    timezone: 'America/Caracas',
    eventType: 'login',
    requestId: 'req-1',
  }, {
    decision: 'allowed',
    reasonCode: 'OK',
  });

  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0], {
    ip: '181.79.1.2',
    subnet: '181.79.1.0/24',
    country: 'VE',
    countrySource: 'browser-timezone',
    region: 'Distrito Capital',
    locale: 'es-VE',
    timezone: 'America/Caracas',
    eventType: 'login',
    decision: 'allowed',
    reasonCode: 'OK',
    requestId: 'req-1',
  });
});
