'use strict';

const { MongoRepository } = require('../internal');
const RegistrationAudit = require('./registration-audit.model');

class RegistrationAuditRepository extends MongoRepository {
  constructor() {
    super(RegistrationAudit);
  }

  /** Conteo agrupado por motivo en una ventana temporal. */
  topReasons(since, limit = 6) {
    // El aggregate de Mongoose se configura con .option(), no con maxTimeMS().
    return this.model.aggregate([
      { $match: { createdAt: { $gte: since }, decision: 'rejected' } },
      { $group: { _id: '$reasonCode', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: limit },
    ]).option({ maxTimeMS: this.queryTimeoutMs > 0 ? this.queryTimeoutMs : undefined });
  }

  /** Últimos registros para el resumen del panel. */
  recent(limit = 8) {
    return this._applyTimeout(this.model.find().sort({ createdAt: -1 }).limit(limit).lean());
  }
}

module.exports = { RegistrationAuditRepository };
