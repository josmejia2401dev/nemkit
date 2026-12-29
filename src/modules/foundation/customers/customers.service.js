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
const { FINAL_CONSUMER } = require('../../../packages/core/fiscal');

class CustomersService extends BaseService {
  constructor() {
    super(new CustomersRepository());
    this.notFoundMessage = 'Customer not found';
  }

  async list(userId, query = {}) {
    const { page, limit, search } = paginationOptions(query);
    if (query.includeSystem === true) await this.ensureFinalConsumer(userId);
    const filter = { userId, recordStatus: RECORD_STATUS.ACTIVE };
    if (query.includeSystem !== true) filter.isSystem = { $ne: true };
    const status = query.status ?? CUSTOMER_STATUS.ACTIVE;
    if (status !== 'all') filter.status = status;
    return this.filterAndPaginate(filter, {
      page,
      limit,
      ...(search ? { search: { value: search, fields: ['fullName', 'documentNumber', 'phone', 'email', 'code'] } } : {}),
      sort: query.includeSystem === true ? { isSystem: -1, fullName: 1 } : { fullName: 1 },
    });
  }

  /** Garantiza el cliente semilla de Consumidor Final para una empresa. */
  async ensureFinalConsumer(userId) {
    const filter = {
      userId,
      systemKey: FINAL_CONSUMER.systemKey,
      status: 'active',
      recordStatus: RECORD_STATUS.ACTIVE,
    };
    const existing = await this.findOne(filter);
    if (existing) return existing;
    try {
      return await this.repository.create({
        userId,
        fullName: FINAL_CONSUMER.fullName,
        documentType: FINAL_CONSUMER.documentType,
        documentNumber: FINAL_CONSUMER.documentNumber,
        phone: '',
        email: '',
        address: '',
        isSystem: true,
        systemKey: FINAL_CONSUMER.systemKey,
        status: 'active',
      }, userId);
    } catch (error) {
      if (error?.code === 11000) {
        const found = await this.findOne(filter);
        if (found) return found;
      }
      throw error;
    }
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
    if (String(data.documentNumber ?? '').trim().toUpperCase() === FINAL_CONSUMER.documentNumber) {
      throw HttpError.badRequest('Document number is reserved for the system final consumer');
    }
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
    if (customer.isSystem) throw HttpError.forbidden('System customer cannot be modified');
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
    if (customer.isSystem) throw HttpError.forbidden('System customer cannot be modified');
    return this.updateById(customer.id ?? customer._id, { status }, userId);
  }

  async options(userId, query = {}) {
    const includeSystem = query.includeSystem === true;
    if (includeSystem) await this.ensureFinalConsumer(userId);
    const search = query.search ? String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : null;
    const rows = await this.repository.findOptions(userId, search, includeSystem);
    return rows.map((row) => ({
      id: row._id,
      code: row.code,
      name: row.fullName,
      fullName: row.fullName,
      documentType: row.documentType ?? 'CC',
      documentNumber: row.documentNumber,
      nitVerificationDigit: row.nitVerificationDigit ?? '',
      phone: row.phone,
      email: row.email ?? '',
      address: row.address ?? '',
      fiscalCity: row.fiscalCity ?? '',
      fiscalDepartment: row.fiscalDepartment ?? '',
      taxRegime: row.taxRegime ?? '',
      isSystem: row.isSystem === true,
      isFinalConsumer: row.systemKey === FINAL_CONSUMER.systemKey,
    }));
  }
}

module.exports = { customersService: new CustomersService(), CustomersService };
