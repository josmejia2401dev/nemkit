'use strict';

const {
  BaseService,
  HttpError,
  RECORD_STATUS,
} = require('../internal');
const { paginationOptions } = require('../query.utils');
const { limitsService } = require('../limits/limits.service');
const { CustomersRepository } = require('./customers.repository');
const {
  CUSTOMER_STATUS,
  CUSTOMER_STATUSES,
} = require('../foundation.constants');

class CustomersService extends BaseService {
  constructor() {
    super(new CustomersRepository());
    this.notFoundMessage = 'Customer not found';
  }

  async list(userId, query = {}) {
    const { page, limit, search } = paginationOptions(query);
    const filter = { userId, recordStatus: RECORD_STATUS.ACTIVE };
    const status = query.status ?? CUSTOMER_STATUS.ACTIVE;
    if (status !== 'all') filter.status = status;
    return this.filterAndPaginate(filter, {
      page,
      limit,
      ...(search ? { search: { value: search, fields: ['fullName', 'documentNumber', 'phone', 'email', 'code'] } } : {}),
      sort: { fullName: 1 },
    });
  }

  async getOwned(id, userId) {
    const customer = await this.findOne({
      _id: id,
      userId,
      recordStatus: RECORD_STATUS.ACTIVE,
    });
    if (!customer) throw HttpError.notFound('Customer not found');
    return customer;
  }

  async getActiveById(id, userId, session = null) {
    const customer = await this.repository.findActiveById(id, userId, session);
    if (!customer) throw HttpError.badRequest('Customer is invalid or inactive');
    return customer;
  }

  /** Compatibilidad con documentos de dominio que referencian un cliente. */
  async getActiveForDocument(id, userId, session = null) {
    const customer = await this.getActiveById(id, userId, session);
    return { ...customer, name: customer.fullName, document: customer.documentNumber };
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
    const customer = await this.getOwned(id, userId);
    if (data.documentNumber !== undefined) {
      await this.#assertDocumentAvailable(userId, data.documentNumber, customer.id ?? customer._id);
    }
    return this.updateById(customer.id ?? customer._id, data, userId);
  }

  async setStatus(id, status, userId) {
    if (!CUSTOMER_STATUSES.includes(status)) {
      throw HttpError.badRequest('Invalid customer status');
    }
    const customer = await this.getOwned(id, userId);
    return this.updateById(customer.id ?? customer._id, { status }, userId);
  }

  async options(userId, query = {}) {
    const search = query.search ? String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : null;
    const rows = await this.repository.findOptions(userId, search);
    return rows.map((row) => ({
      id: row._id,
      code: row.code,
      name: row.fullName,
      fullName: row.fullName,
      documentNumber: row.documentNumber,
      phone: row.phone,
    }));
  }
}

module.exports = { customersService: new CustomersService(), CustomersService };
