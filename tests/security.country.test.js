'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { configureFoundation } = require('../src/modules/foundation/context');
const { normalizeCountryCode, resolveCountryDecision } = require('../src/modules/foundation/security/security.utils');

const warnings = [];
const observations = [];

configureFoundation({
  env: {
    TURNSTILE_SECRET_KEY: 'test-secret',
    GEO_OBSERVATION_TTL_DAYS: '30',
  },
  logger: {
    info() {},
    warn(...args) { warnings.push(args); },
    error() {},
    debug() {},
  },
});

const { SecurityCountryRepository } = require('../src/modules/foundation/security/security-country/security-country.repository');
const { securityExceptionService } = require('../src/modules/foundation/security/security-exceptions/security-exception.service');
const { blockedIpService } = require('../src/modules/foundation/security/blocked-ips/blocked-ip.service');
const { blockedEmailService } = require('../src/modules/foundation/security/blocked-emails/blocked-email.service');
const { turnstileService } = require('../src/modules/foundation/security/turnstile.service');
const { registrationAuditService } = require('../src/modules/foundation/security/registration-audit/registration-audit.service');
const { geoObservationService } = require('../src/modules/foundation/security/geo-observations/geo-observation.service');
const { registrationSecurity } = require('../src/modules/foundation/security/registration-security.service');
const { invalidateSecurityConfig } = require('../src/modules/foundation/security/security.config');
const GeoObservation = require('../src/modules/foundation/security/geo-observations/geo-observation.model');
const { GeoObservationService } = require('../src/modules/foundation/security/geo-observations/geo-observation.service');

const original = {
  activeCodes: SecurityCountryRepository.prototype.activeCodes,
  findMatch: securityExceptionService.findMatch,
  blockedIp: blockedIpService.findBlocking,
  blockedEmail: blockedEmailService.findBlocking,
  turnstile: turnstileService.verify,
  audit: registrationAuditService.record,
  observation: geoObservationService.record,
};

test.before(() => {
  SecurityCountryRepository.prototype.activeCodes = async () => ['CO'];
  securityExceptionService.findMatch = async () => null;
  blockedIpService.findBlocking = async () => null;
  blockedEmailService.findBlocking = async () => null;
  turnstileService.verify = async () => ({ success: true, errorCode: null });
  registrationAuditService.record = async () => ({});
  geoObservationService.record = async (attempt, result) => {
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
  geoObservationService.record = original.observation;
});

test('normaliza códigos ISO y decide contra la lista permitida', () => {
  assert.equal(normalizeCountryCode(' co '), 'CO');
  assert.equal(normalizeCountryCode('xx'), 'XX');
  assert.equal(normalizeCountryCode('COL'), null);
  assert.equal(normalizeCountryCode(''), null);
  assert.equal(normalizeCountryCode(null), null);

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

test('el modelo de observaciones define TTL configurable e índices de consulta', () => {
  const indexes = GeoObservation.schema.indexes();
  const ttl = indexes.find(([spec]) => spec.createdAt === 1 && Object.keys(spec).length === 1);
  assert.ok(ttl, 'índice TTL sobre createdAt');
  assert.equal(ttl[1].expireAfterSeconds, 30 * 24 * 60 * 60);
  assert.ok(indexes.some(([spec]) => spec.ip === 1 && spec.createdAt === -1));
  assert.ok(indexes.some(([spec]) => spec.country === 1 && spec.createdAt === -1));
});

test('GeoObservationService normaliza y guarda los campos de la observación', async () => {
  const saved = [];
  const service = new GeoObservationService({
    async create(data, userId) {
      saved.push({ data, userId });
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
    userId: 42,
  });

  assert.equal(saved.length, 1);
  assert.equal(saved[0].userId, 42);
  assert.deepEqual(saved[0].data, {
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
    userId: 42,
  });
});
