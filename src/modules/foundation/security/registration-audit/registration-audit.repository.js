'use strict';

const { MongoRepository } = require('../../internal');
const RegistrationAudit = require('./registration-audit.model');

class RegistrationAuditRepository extends MongoRepository {
  constructor() {
    super(RegistrationAudit);
  }

  /** Conteo agrupado por motivo en una ventana temporal. */
  topReasons(since, limit = 6) {
    // El aggregate de Mongoose se configura con .option(), no con maxTimeMS().
    return this.model.aggregate([
      { $match: { createdAt: { $gte: since }, decision: { $in: ['rejected', 'blocked'] } } },
      { $group: { _id: '$reasonCode', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: limit },
    ]).option({ maxTimeMS: this.queryTimeoutMs > 0 ? this.queryTimeoutMs : undefined });
  }

  /** Últimos registros para el resumen del panel. */
  recent(limit = 8) {
    return this._applyTimeout(this.model.find().sort({ createdAt: -1 }).limit(limit).lean());
  }

  /** Exportación acotada: evita volcar una colección enorme de una sola vez. */
  exportRows(filter, limit = 5000) {
    return this._applyTimeout(
      this.model.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
    );
  }

  /** Purga definitiva (no soft delete): la evidencia se elimina por política. */
  async purge(filter) {
    const result = await this.model.deleteMany(filter);
    return { deleted: result.deletedCount ?? 0 };
  }

  /** Conteos agrupados por motivo, país y señal. */
  stats(filter) {
    const pipeline = this.model.aggregate([
      { $match: filter },
      {
        $facet: {
          total: [{ $count: 'value' }],
          byReason: [
            { $group: { _id: '$reasonCode', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 12 },
          ],
          byCountry: [
            { $group: { _id: '$country', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 12 },
          ],
          bySignal: [
            { $unwind: '$signals' },
            { $group: { _id: '$signals', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
          ],
        },
      },
    ]);
    if (this.queryTimeoutMs > 0) pipeline.option({ maxTimeMS: this.queryTimeoutMs });
    return pipeline;
  }
}

module.exports = { RegistrationAuditRepository };
