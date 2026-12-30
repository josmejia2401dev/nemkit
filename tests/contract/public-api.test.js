'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const snapshot = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'public-api.snapshot.json'), 'utf8'),
);
const nemkit = require('../../src');

function sortedKeys(value) {
  return Object.keys(value).sort();
}

test('la superficie pública de nemkit coincide con el snapshot de contrato', () => {
  const currentExports = {};
  for (const key of sortedKeys(nemkit)) {
    currentExports[key] = typeof nemkit[key];
  }

  assert.deepEqual(
    currentExports,
    snapshot.exports,
    'La superficie exportada cambió. Si el cambio es aditivo, actualiza public-api.snapshot.json en el mismo PR; si elimina o renombra, requiere versión mayor.',
  );
});

test('cada módulo expone exactamente los símbolos del snapshot', () => {
  const currentModules = {};
  for (const [name, mod] of Object.entries(nemkit.modules)) {
    currentModules[name] = sortedKeys(mod);
  }

  assert.deepEqual(
    currentModules,
    snapshot.modules,
    'La superficie de un submódulo de nemkit cambió respecto al snapshot de contrato.',
  );
});

test('las librerías base y helpers críticos mantienen su tipo', () => {
  assert.equal(typeof nemkit.express, 'function');
  assert.equal(typeof nemkit.mongoose, 'object');
  assert.equal(typeof nemkit.jwt, 'object');
  assert.equal(typeof nemkit.createApp, 'function');
  assert.equal(typeof nemkit.createServer, 'function');
  assert.equal(typeof nemkit.createFoundation, 'function');
  assert.equal(typeof nemkit.foundation, 'object');
  assert.equal(typeof nemkit.HttpError, 'function');
  assert.equal(typeof nemkit.MongoRepository, 'function');
  assert.equal(typeof nemkit.BaseService, 'function');
  assert.equal(typeof nemkit.applyPlatformSchema, 'function');
  assert.equal(typeof nemkit.createValidator, 'function');
  assert.equal(typeof nemkit.success, 'function');
  assert.equal(typeof nemkit.created, 'function');
  assert.equal(typeof nemkit.paginated, 'function');
  assert.equal(typeof nemkit.requestIdMiddleware, 'function');
  assert.equal(typeof nemkit.createErrorMiddleware, 'function');
});

test('las constantes compartidas permanecen congeladas', () => {
  assert.ok(Object.isFrozen(nemkit.foundation.constants));
  assert.ok(Object.isFrozen(nemkit.foundation.constants.LIMIT_PERIOD));
  assert.ok(Object.isFrozen(nemkit.foundation.constants.ACCOUNT_TYPE));
  assert.ok(Array.isArray(nemkit.foundation.constants.ACCOUNT_TYPES));
  assert.ok(Array.isArray(nemkit.TAX_TYPES));
  assert.equal(typeof nemkit.PATTERNS, 'object');
});

test('HttpError conserva fábricas y forma de error', () => {
  const error = nemkit.HttpError.badRequest('payload inválido');
  assert.equal(error.statusCode, 400);
  assert.equal(error.code, 'HTTP_ERROR');
  assert.equal(error.isOperational, true);

  const coded = new nemkit.HttpError(409, 'conflicto', { code: 'TEST_CODE' });
  assert.equal(coded.statusCode, 409);
  assert.equal(coded.code, 'TEST_CODE');

  for (const factory of ['badRequest', 'unauthorized', 'forbidden', 'notFound', 'conflict', 'internal']) {
    assert.equal(typeof nemkit.HttpError[factory], 'function');
  }
});
