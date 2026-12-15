'use strict';

const { BaseService, HttpError, RECORD_STATUS } = require('../internal');
const { paginationOptions } = require('../query.utils');
const { limitsService } = require('../limits/limits.service');
const { SuppliersRepository } = require('./suppliers.repository');
const { CUSTOMER_STATUS, CUSTOMER_STATUSES } = require('../foundation.constants');

class SuppliersService extends BaseService {
  constructor() {
    super(new SuppliersRepository());
    this.notFoundMessage = 'Supplier not found';
  }

  async list(userId, query = {}) {
    const { page, limit, search } = paginationOptions(query);
    const filter = { userId, recordStatus: RECORD_STATUS.ACTIVE };
    const status = query.status ?? CUSTOMER_STATUS.ACTIVE;
    if (status !== 'all') filter.status = status;
    return this.filterAndPaginate(filter, {
      page,
      limit,
      ...(search ? { search: { value: search, fields: ['name', 'documentNumber', 'phone', 'email', 'code'] } } : {}),
      sort: { name: 1 },
    });
  }

  async getOwned(id, userId) {
    const supplier = await this.findOne({
      _id: id,
      userId,
      recordStatus: RECORD_STATUS.ACTIVE,
    });
    if (!supplier) throw HttpError.notFound('Supplier not found');
    return supplier;
  }

  async getActiveById(id, userId, session = null) {
    const supplier = await this.repository.findActiveById(id, userId, session);
    if (!supplier) throw HttpError.badRequest('Supplier is invalid or inactive');
    return supplier;
  }

  /** Compatibilidad con documentos de dominio que referencian un proveedor. */
  async getActiveForDocument(id, userId, session = null) {
    const supplier = await this.getActiveById(id, userId, session);
    return { ...supplier, document: supplier.documentNumber };
  }

  async #assertDocumentAvailable(userId, documentNumber, excludeId = null) {
    if (!documentNumber) return;
    const existing = await this.repository.findByDocument(userId, documentNumber, excludeId);
    if (existing) throw HttpError.conflict('Document is already registered');
  }

  async create(data, userId) {
    await limitsService.assertCanCreate(userId, 'contacts');
    await this.#assertDocumentAvailable(userId, data.documentNumber);
    return this.repository.create({
      ...data,
      userId,
      status: data.status ?? CUSTOMER_STATUS.ACTIVE,
    }, userId);
  }

  async update(id, data, userId) {
    const supplier = await this.getOwned(id, userId);
    if (data.documentNumber !== undefined) {
      await this.#assertDocumentAvailable(userId, data.documentNumber, supplier.id ?? supplier._id);
    }
    return this.updateById(supplier.id ?? supplier._id, data, userId);
  }

  async setStatus(id, status, userId) {
    if (!CUSTOMER_STATUSES.includes(status)) {
      throw HttpError.badRequest('Invalid supplier status');
    }
    const supplier = await this.getOwned(id, userId);
    return this.updateById(supplier.id ?? supplier._id, { status }, userId);
  }

  async options(userId, query = {}) {
    const search = query.search ? String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : null;
    const rows = await this.repository.findOptions(userId, search);
    return rows.map((row) => ({
      id: row._id,
      code: row.code,
      name: row.name,
      documentNumber: row.documentNumber,
      phone: row.phone,
    }));
  }
}

module.exports = { suppliersService: new SuppliersService(), SuppliersService };
