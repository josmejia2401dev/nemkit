'use strict';

const { MongoRepository, RECORD_STATUS } = require('../../internal');
const SecurityException = require('./security-exceptions.model');
const { BLOCK_STATUS } = require('../shared/security.constants');

class SecurityExceptionRepository extends MongoRepository {
  constructor() {
    super(SecurityException);
  }

  /** Excepciones activas; es la lectura que usa el motor en cada intento. */
  async activeEntries() {
    return this._applyTimeout(this.model.find({
      recordStatus: RECORD_STATUS.ACTIVE,
      status: BLOCK_STATUS.ACTIVE,
    }).select('kind value').lean());
  }
}

module.exports = { SecurityExceptionRepository };
