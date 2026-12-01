'use strict';

const { MongoRepository } = require('../internal');
const LegalAcceptance = require('./legal.model');

class LegalRepository extends MongoRepository {
  constructor() {
    super(LegalAcceptance);
  }

  /** Última aceptación registrada del usuario (histórico descendente). */
  async findLatestByUser(userId) {
    const doc = await this.model
      .findOne({ userId, ...this._baseFilter() })
      .sort({ createdAt: -1 });
    return this.normalizeOutput(doc);
  }
}

module.exports = { LegalRepository };
