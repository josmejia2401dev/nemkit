'use strict';

const { MongoRepository, RECORD_STATUS } = require('../../internal');
const BlockedIp = require('./blocked-ips.model');
const { BLOCK_STATUS } = require('../shared/security.constants');

class BlockedIpRepository extends MongoRepository {
  constructor() {
    super(BlockedIp);
  }

  /** Bloqueos activos. El match de CIDR se resuelve en el servicio. */
  findActiveEntries() {
    return this._applyTimeout(this.model.find({
      recordStatus: RECORD_STATUS.ACTIVE,
      status: BLOCK_STATUS.ACTIVE,
    }).lean());
  }

  countActive() {
    return this._applyTimeout(this.model.countDocuments({
      recordStatus: RECORD_STATUS.ACTIVE,
      status: BLOCK_STATUS.ACTIVE,
    }));
  }
}

module.exports = { BlockedIpRepository };
