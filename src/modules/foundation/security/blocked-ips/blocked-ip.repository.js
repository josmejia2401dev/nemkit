'use strict';

const { MongoRepository, RECORD_STATUS } = require('../../internal');
const BlockedIp = require('./blocked-ip.model');
const { BLOCK_STATUS } = require('../security.constants');

class BlockedIpRepository extends MongoRepository {
  constructor() {
    super(BlockedIp);
  }

  /** Bloqueos activos y vigentes. El match de CIDR se resuelve en el servicio. */
  findActiveVigent(at = new Date()) {
    return this._applyTimeout(this.model.find({
      recordStatus: RECORD_STATUS.ACTIVE,
      status: BLOCK_STATUS.ACTIVE,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: at } }],
    }).lean());
  }

  countActive(at = new Date()) {
    return this._applyTimeout(this.model.countDocuments({
      recordStatus: RECORD_STATUS.ACTIVE,
      status: BLOCK_STATUS.ACTIVE,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: at } }],
    }));
  }
}

module.exports = { BlockedIpRepository };
