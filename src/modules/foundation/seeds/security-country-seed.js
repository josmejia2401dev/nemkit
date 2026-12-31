'use strict';

const { UniqueNumberUtil, RECORD_STATUS } = require('../internal');
const SecurityCountry = require('../security/security-country/security-country.model');
const { DEFAULT_ALLOWED_COUNTRIES } = require('../security/security-country/security-country.defaults');
const { countryName } = require('../security/security-country/security-country.catalog');
const { BLOCK_STATUS } = require('../security/shared/security.constants');
const { logEvent } = require('../event-log');

/**
 * Siembra la lista blanca por defecto la primera vez que arranca una base.
 *
 * Solo actúa si no hay países configurados: si el administrador ya creó su
 * lista, la semilla no la toca. Es idempotente y tolera carreras entre
 * instancias (la restricción única de `code` evita duplicados).
 */
async function seedSecurityCountries() {
  const existing = await SecurityCountry.countDocuments({
    recordStatus: RECORD_STATUS.ACTIVE,
  });
  if (existing > 0) return 0;

  const documents = DEFAULT_ALLOWED_COUNTRIES.map((code) => ({
    _id: UniqueNumberUtil.generateRaw(),
    code,
    name: countryName(code),
    status: BLOCK_STATUS.ACTIVE,
    notes: '',
    source: 'seed',
    recordStatus: RECORD_STATUS.ACTIVE,
  }));

  try {
    await SecurityCountry.insertMany(documents, { ordered: false });
  } catch (error) {
    if (error?.code === 11000) return 0;
    throw error;
  }

  logEvent('info', 'seeds.security_countries.seeded', {
    count: documents.length,
    countries: DEFAULT_ALLOWED_COUNTRIES,
  });
  return documents.length;
}

module.exports = { seedSecurityCountries };
