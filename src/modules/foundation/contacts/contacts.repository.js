'use strict';

const { MongoRepository, RECORD_STATUS } = require('../internal');
const { escapeRegex } = require('../query.utils');
const { applyMongoTimeout } = require('../../../packages/adapters/mongo/mongo-query');
const Customer = require('../customers/customers.model');
const Supplier = require('../suppliers/suppliers.model');
const { CONTACT_KIND } = require('../foundation.constants');

/**
 * Fachada de lectura sobre los modelos de customers y suppliers.
 * No tiene colección propia: comparte los modelos de los módulos dueños.
 */
class ContactsRepository extends MongoRepository {
  constructor() {
    super(Customer);
  }

  #pipeline({ userId, search = null, status = null, kind = 'all', page = 1, limit = 20 }) {
    const pipeline = [
      { $match: { userId, recordStatus: RECORD_STATUS.ACTIVE, isSystem: { $ne: true } } },
      { $addFields: { kind: CONTACT_KIND.CUSTOMER, name: '$fullName' } },
      {
        $unionWith: {
          coll: Supplier.collection.name,
          pipeline: [
            { $match: { userId, recordStatus: RECORD_STATUS.ACTIVE } },
            { $addFields: { kind: CONTACT_KIND.SUPPLIER, name: '$name' } },
          ],
        },
      },
    ];
    if (kind !== 'all') pipeline.push({ $match: { kind } });
    if (status) pipeline.push({ $match: { status } });
    if (search) {
      const regex = new RegExp(escapeRegex(search), 'i');
      pipeline.push({
        $match: {
          $or: [
            { name: regex },
            { documentNumber: regex },
            { phone: regex },
            { email: regex },
            { code: regex },
          ],
        },
      });
    }
    pipeline.push({ $sort: { name: 1, _id: 1 } });
    pipeline.push({
      $facet: {
        data: [{ $skip: (page - 1) * limit }, { $limit: limit }],
        total: [{ $count: 'value' }],
      },
    });
    return pipeline;
  }

  async list(query) {
    const page = Number(query.page) || 1;
    const limit = Number(query.limit) || 20;
    const [result] = await applyMongoTimeout(
      this.model.aggregate(this.#pipeline({ ...query, page, limit })),
      this.queryTimeoutMs,
    );
    const total = result?.total?.[0]?.value ?? 0;
    return {
      data: (result?.data ?? []).map((row) => ({
        id: row._id,
        kind: row.kind,
        code: row.code ?? '',
        name: row.name,
        fullName: row.fullName ?? row.name,
        documentNumber: row.documentNumber ?? '',
        phone: row.phone ?? '',
        email: row.email ?? '',
        address: row.address ?? '',
        status: row.status,
      })),
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        hasNext: page * limit < total,
        hasPrev: page > 1,
      },
    };
  }

  async options({ userId, search = null, kind = 'all' }) {
    const [result] = await applyMongoTimeout(
      this.model.aggregate(this.#pipeline({ userId, search, kind, page: 1, limit: 500 })),
      this.queryTimeoutMs,
    );
    return (result?.data ?? []).map((row) => ({
      id: row._id,
      kind: row.kind,
      code: row.code ?? '',
      name: row.name,
      documentNumber: row.documentNumber ?? '',
      phone: row.phone ?? '',
    }));
  }
}

module.exports = { ContactsRepository };
