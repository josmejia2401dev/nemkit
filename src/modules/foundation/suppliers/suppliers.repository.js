'use strict';

const { MongoRepository, RECORD_STATUS, UniqueNumberUtil } = require('../internal');
const Supplier = require('./suppliers.model');

function supplierCode(id) {
  return `PRV-${Number(id).toString(36).toUpperCase()}`;
}

class SuppliersRepository extends MongoRepository {
  constructor() {
    super(Supplier);
  }

  async create(data, userId = null) {
    const id = data._id ?? UniqueNumberUtil.generateRaw();
    return super.create({ ...data, _id: id, code: data.code || supplierCode(id) }, userId);
  }

  findByDocument(userId, documentNumber, excludeId = null) {
    const filter = {
      userId,
      documentNumber: String(documentNumber).trim().toUpperCase(),
      recordStatus: RECORD_STATUS.ACTIVE,
    };
    if (excludeId != null) filter._id = { $ne: excludeId };
    return this.findOne(filter);
  }

  findActiveById(id, userId, session = null) {
    let query = this.model.findOne({ _id: id, userId, status: 'active', recordStatus: RECORD_STATUS.ACTIVE });
    if (session) query = query.session(session);
    return this._applyTimeout(query.lean());
  }

  findOptions(userId, search = null) {
    const filter = { userId, status: 'active', recordStatus: RECORD_STATUS.ACTIVE };
    if (search) {
      const regex = new RegExp(search, 'i');
      filter.$or = [
        { name: regex },
        { documentNumber: regex },
        { phone: regex },
        { code: regex },
      ];
    }
    return this._applyTimeout(this.model.find(filter)
      .select('_id code name documentNumber phone')
      .sort({ name: 1 })
      .limit(500)
      .lean());
  }
}

module.exports = { SuppliersRepository };
