'use strict';

const { MongoRepository, RECORD_STATUS } = require('../../internal');
const SecurityCountry = require('./security-country.model');
const { BLOCK_STATUS } = require('../security.constants');

class SecurityCountryRepository extends MongoRepository {
  constructor() {
    super(SecurityCountry);
  }

  /**
   * Reglas activas y vigentes indexadas por código. Es la lectura que usa el
   * motor en cada intento; se mantiene en caché desde `security.config`.
   */
  async activeRules(at = new Date()) {
    const docs = await this._applyTimeout(this.model.find({
      recordStatus: RECORD_STATUS.ACTIVE,
      status: BLOCK_STATUS.ACTIVE,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: at } }],
    }).select('code action').lean());
    return docs;
  }

  /** Códigos configurados (activos o no) para el catálogo de la UI. */
  async configuredCodes() {
    const docs = await this._applyTimeout(this.model.find({
      recordStatus: RECORD_STATUS.ACTIVE,
    }).select('code action status').lean());
    return docs;
  }
}

module.exports = { SecurityCountryRepository };
