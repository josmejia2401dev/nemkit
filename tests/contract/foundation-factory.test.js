'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createFoundation,
  configureFoundation,
  isConfigured,
  getContext,
} = require('../../src/modules/foundation');

const ENV = {
  TURNSTILE_SECRET_KEY: 'contract-test-secret',
  TURNSTILE_ACTION: 'register',
  TURNSTILE_HOSTNAMES: '',
  TURNSTILE_TIMEOUT_MS: '1000',
  JWT_SECRET: 'contract-access-secret',
  JWT_REFRESH_SECRET: 'contract-refresh-secret',
  JWT_EXPIRES_IN: '15m',
  JWT_REFRESH_EXPIRES_IN: '7d',
};

const plans = {
  free: {
    code: 'free',
    name: 'Gratuito',
    price: 0,
    currency: 'COP',
    limits: { customers: { max: 5, period: 'total' } },
    caps: {},
    features: {},
  },
};

function noopLogger() {
  return { info() {}, warn() {}, error() {}, debug() {}, child() { return noopLogger(); } };
}

test('configureFoundation exige env y logger del proyecto', () => {
  assert.throws(() => configureFoundation({ logger: noopLogger() }), /options\.env/);
  assert.throws(() => configureFoundation({ env: ENV }), /options\.logger/);
});

test('createFoundation devuelve la superficie contractual del foundation', () => {
  const foundation = createFoundation({
    env: ENV,
    logger: noopLogger(),
    plans,
    productName: 'Contract Test',
    push: { mode: 'external' },
  });

  assert.equal(isConfigured(), true);
  assert.equal(getContext().productName, 'Contract Test');

  for (const key of [
    'router', 'models', 'services', 'middlewares',
    'seedAdmin', 'seedSecurityCountries', 'syncIndexes',
    'constants', 'paginationOptions', 'escapeRegex',
  ]) {
    assert.ok(key in foundation, `falta la propiedad contractual "${key}"`);
  }

  assert.equal(typeof foundation.router, 'function');
  assert.equal(typeof foundation.seedAdmin, 'function');
  assert.equal(typeof foundation.seedSecurityCountries, 'function');
  assert.equal(typeof foundation.syncIndexes, 'function');
  assert.equal(typeof foundation.paginationOptions, 'function');
  assert.equal(typeof foundation.escapeRegex, 'function');
  assert.ok(Object.isFrozen(foundation.constants));

  // Con `push.mode = 'external'`, los modelos/servicios de Web Push local no
  // se montan en foundation (los sirve el servicio externo).
  for (const model of [
    'User', 'Token', 'Employee', 'Customer', 'Supplier', 'CashWithdrawal',
    'Payment', 'Feedback', 'BlockedEmail', 'BlockedIp', 'RegistrationAudit',
    'SecurityCountry', 'SecurityException', 'LegalAcceptance',
  ]) {
    assert.ok(foundation.models[model], `falta el modelo fundacional "${model}"`);
  }
  for (const pushModel of ['PushDevice', 'PushCampaign', 'PushDelivery', 'PushRead']) {
    assert.equal(foundation.models[pushModel], undefined, `${pushModel} no debe montarse en modo external`);
  }

  for (const service of [
    'users', 'employees', 'customers', 'suppliers', 'contacts',
    'cashWithdrawals', 'payments', 'tokens', 'limits', 'feedback',
    'auth', 'authEmployee', 'usersProfile', 'employeesProfile',
    'sysOverview', 'sysCompanies', 'sysUsers', 'sysEmployees',
    'blockedEmails', 'blockedIps', 'registrationAudit', 'registrationSecurity',
    'securityCountries', 'securityExceptions', 'legal',
  ]) {
    assert.ok(foundation.services[service], `falta el servicio fundacional "${service}"`);
  }
  assert.equal(foundation.services.push, undefined, 'push local no debe montarse en modo external');

  for (const middleware of [
    'authenticate', 'requireCompany', 'requireCompanyAdmin',
    'requireCompanyMember', 'requireCompanyOrSuperAdmin', 'requireEmployee',
    'requireRole', 'requireSuperAdmin', 'scopeCompany', 'scopeEmployee',
  ]) {
    assert.equal(typeof foundation.middlewares[middleware], 'function', `falta el middleware "${middleware}"`);
  }
});

test('createFoundation falla si Turnstile no está configurado', () => {
  assert.throws(
    () => createFoundation({
      env: { ...ENV, TURNSTILE_SECRET_KEY: '' },
      logger: noopLogger(),
      plans,
    }),
    /TURNSTILE_SECRET_KEY/,
  );
});
