'use strict';

const { MongoRepository, RECORD_STATUS } = require('../../internal');
const SecurityException = require('./security-exception.model');
const { BLOCK_STATUS } = require('../security.constants');

class SecurityExceptionRepository extends MongoRepository {
  constructor() {
    super(SecurityException);
  }

  /** Excepciones vigentes; es la lectura que usa el motor en cada intento. */
  async activeEntries(at = new Date()) {
    return this._applyTimeout(this.model.find({
      recordStatus: RECORD_STATUS.ACTIVE,
      status: BLOCK_STATUS.ACTIVE,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: at } }],
    }).select('kind value').lean());
  }
}

module.exports = { SecurityExceptionRepository };
