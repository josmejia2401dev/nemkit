'use strict';

const { MongoRepository, RECORD_STATUS } = require('../../internal');
const SecurityCountry = require('./security-country.model');
const { BLOCK_STATUS } = require('../shared/security.constants');

class SecurityCountryRepository extends MongoRepository {
  constructor() {
    super(SecurityCountry);
  }

  /**
   * Códigos permitidos y activos. Es la lectura que usa el motor en cada
   * intento; se mantiene en caché desde `security.config`.
   */
  async activeCodes() {
    const docs = await this._applyTimeout(this.model.find({
      recordStatus: RECORD_STATUS.ACTIVE,
      status: BLOCK_STATUS.ACTIVE,
    }).select('code').lean());
    return docs.map((doc) => doc.code);
  }

  /** Códigos configurados (activos o no) para el catálogo de la UI. */
  async configuredCodes() {
    const docs = await this._applyTimeout(this.model.find({
      recordStatus: RECORD_STATUS.ACTIVE,
    }).select('code status').lean());
    return docs;
  }
}

module.exports = { SecurityCountryRepository };
