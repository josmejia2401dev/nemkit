'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const geoip = require('../src/packages/adapters/geoip');

test('el snapshot DB-IP Lite está disponible y resuelve Colombia correctamente', () => {
  assert.equal(geoip.isAvailable(), true);
  const info = geoip.getDatabaseInfo();
  assert.equal(info.source, 'dbip-lite');
  assert.ok(info.buildEpoch);

  const cases = [
    ['181.79.153.82', 'CO'],
    ['181.78.0.1', 'CO'],
    ['181.79.0.1', 'CO'],
    ['181.49.0.1', 'CO'],
    ['191.95.130.32', 'CO'],
    ['186.84.0.1', 'CO'],
    ['2800:484::1', 'CO'],
    ['181.80.0.1', 'AR'],
    ['2806:1080::1', 'MX'],
    ['8.8.8.8', 'US'],
    ['1.1.1.1', 'AU'],
  ];

  for (const [ip, expected] of cases) {
    assert.deepEqual(
      geoip.resolveCountry(ip),
      { country: expected, source: 'dbip-lite' },
      `${ip} debería resolver ${expected}`,
    );
  }
});

test('devuelve null para IP inválida o privada', () => {
  assert.equal(geoip.resolveCountry('127.0.0.1'), null);
  assert.equal(geoip.resolveCountry('10.0.0.5'), null);
  assert.equal(geoip.resolveCountry('no-es-ip'), null);
  assert.equal(geoip.resolveCountry(''), null);
});

test('respeta GEOIP_DBIP_PATH y falla de forma segura si el snapshot no existe', () => {
  const previous = process.env.GEOIP_DBIP_PATH;
  try {
    process.env.GEOIP_DBIP_PATH = '/tmp/nemkit-missing-dbip.mmdb';
    geoip.clearCache();
    assert.equal(geoip.isAvailable(), false);
    assert.equal(geoip.resolveCountry('181.79.153.82'), null);
  } finally {
    if (previous === undefined) delete process.env.GEOIP_DBIP_PATH;
    else process.env.GEOIP_DBIP_PATH = previous;
    geoip.clearCache();
  }
  assert.equal(geoip.isAvailable(), true);
});

test('registration-security prioriza el snapshot DB-IP sobre geoip-lite', () => {
  const { countryFromGeoip } = require('../src/modules/foundation/security/registration-security.service');
  assert.deepEqual(countryFromGeoip('181.79.153.82'), { country: 'CO', source: 'dbip-lite' });
  assert.deepEqual(countryFromGeoip('181.80.0.1'), { country: 'AR', source: 'dbip-lite' });
  assert.deepEqual(countryFromGeoip(''), { country: null, source: null });
});
