'use strict';

const { MongoRepository, RECORD_STATUS, UniqueNumberUtil } = require('../internal');
const Customer = require('./customers.model');

function customerCode(id) {
  return `CLI-${Number(id).toString(36).toUpperCase()}`;
}

class CustomersRepository extends MongoRepository {
  constructor() {
    super(Customer);
  }

  async create(data, userId = null) {
    const id = data._id ?? UniqueNumberUtil.generateRaw();
    return super.create({ ...data, _id: id, code: data.code || customerCode(id) }, userId);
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

  findOptions(userId, search = null, includeSystem = false) {
    const filter = { userId, status: 'active', recordStatus: RECORD_STATUS.ACTIVE };
    if (!includeSystem) filter.isSystem = { $ne: true };
    if (search) {
      const regex = new RegExp(search, 'i');
      filter.$or = [
        { fullName: regex },
        { documentNumber: regex },
        { phone: regex },
        { code: regex },
      ];
    }
    return this._applyTimeout(this.model.find(filter)
      .select('_id code fullName documentType documentNumber nitVerificationDigit phone email address fiscalCity fiscalDepartment taxRegime isSystem systemKey')
      .sort({ isSystem: -1, fullName: 1 })
      .limit(500)
      .lean());
  }
}

module.exports = { CustomersRepository };
