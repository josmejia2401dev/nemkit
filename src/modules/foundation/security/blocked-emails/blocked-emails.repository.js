'use strict';

const { MongoRepository, UniqueNumberUtil, RECORD_STATUS } = require('../../internal');
const BlockedEmail = require('./blocked-emails.model');
const { BLOCK_KIND, BLOCK_STATUS, BLOCK_REASON, BLOCK_SOURCE } = require('../shared/security.constants');

class BlockedEmailRepository extends MongoRepository {
  constructor() {
    super(BlockedEmail);
  }

  /** Bloqueos activos que aplican a un correo o sus dominios padre. */
  findActiveMatches(email, domains) {
    const values = [email, ...(domains ?? [])].filter(Boolean);
    return this._applyTimeout(this.model.find({
      recordStatus: RECORD_STATUS.ACTIVE,
      status: BLOCK_STATUS.ACTIVE,
      value: { $in: values },
    }).lean());
  }

  /** Inserta la semilla de dominios desechables de forma idempotente. */
  async seedDisposable(domains) {
    if (!domains.length) return 0;
    const operations = domains.map((domain) => ({
      updateOne: {
        filter: {
          kind: BLOCK_KIND.DOMAIN,
          value: domain,
          recordStatus: RECORD_STATUS.ACTIVE,
          status: BLOCK_STATUS.ACTIVE,
        },
        update: {
          $setOnInsert: {
            _id: UniqueNumberUtil.generateRaw(),
            kind: BLOCK_KIND.DOMAIN,
            value: domain,
            reason: BLOCK_REASON.DISPOSABLE,
            source: BLOCK_SOURCE.SEED,
            status: BLOCK_STATUS.ACTIVE,
            notes: 'Lista base de correos temporales',
            recordStatus: RECORD_STATUS.ACTIVE,
          },
        },
        upsert: true,
      },
    }));
    // bulkWrite devuelve una promesa nativa: no admite maxTimeMS como una Query.
    const result = await this.model.bulkWrite(operations, { ordered: false });
    return result.upsertedCount ?? 0;
  }
}

module.exports = { BlockedEmailRepository };
