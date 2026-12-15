'use strict';

const { BaseService, HttpError, RECORD_STATUS } = require('../internal');
const { paginationOptions } = require('../query.utils');
const { getEnv } = require('../context');
const { usersService } = require('../users/users.service');
const { PaymentsRepository } = require('./payments.repository');
const { paymentCreateSchema } = require('./payments.validator');
const { PAYMENT_STATUS, PAYMENT_METHOD } = require('./payments.model');

function positiveInteger(value, field) {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(number) || number < 1) {
    throw HttpError.badRequest(`${field} must be a positive integer`);
  }
  return number;
}

function normalizePhone(value) {
  return typeof value === 'string' ? value.trim() : '';
}

class PaymentsService extends BaseService {
  constructor() {
    super(new PaymentsRepository());
    this.notFoundMessage = 'Payment not found';
  }

  /** Datos de consignación para el titular; la referencia sale del token/sesión. */
  getInstructions(user) {
    const tenantId = user?.userId ?? user?.id ?? null;
    const phone = normalizePhone(getEnv().PAYMENT_NEQUI_PHONE);
    return {
      provider: PAYMENT_METHOD.NEQUI,
      providerLabel: 'Nequi',
      phone,
      reference: tenantId != null ? String(tenantId) : '',
      configured: Boolean(phone),
      instructions: phone
        ? 'Realiza una consignación por Nequi y escribe la referencia en la descripción.'
        : 'El número de Nequi para pagos aún no está configurado.',
    };
  }

  async listMine(userId, query = {}) {
    const { page, limit } = paginationOptions(query);
    const filter = { userId, recordStatus: RECORD_STATUS.ACTIVE };
    if (query.status) filter.status = query.status;
    if (query.planCode) filter.planCode = query.planCode;
    return this.filterAndPaginate(filter, {
      page,
      limit,
      sort: { createdAt: -1, _id: -1 },
    });
  }

  async getMine(id, userId) {
    const paymentId = positiveInteger(id, 'paymentId');
    const payment = await this.findOne({
      _id: paymentId,
      userId,
      recordStatus: RECORD_STATUS.ACTIVE,
    });
    if (!payment) throw HttpError.notFound('Payment not found');
    return payment;
  }

  async listAll(query = {}) {
    const { page, limit, search } = paginationOptions(query);
    const filter = { recordStatus: RECORD_STATUS.ACTIVE };
    if (query.status) filter.status = query.status;
    if (query.planCode) filter.planCode = query.planCode;
    return this.filterAndPaginate(filter, {
      page,
      limit,
      sort: { createdAt: -1, _id: -1 },
      ...(search
        ? {
          search: {
            value: search,
            fields: [
              'userSnapshot.fullName',
              'userSnapshot.email',
              'userSnapshot.companyName',
              'planName',
              'reference',
            ],
          },
        }
        : {}),
    });
  }

  async getAny(id) {
    const paymentId = positiveInteger(id, 'paymentId');
    const payment = await this.findOne({
      _id: paymentId,
      recordStatus: RECORD_STATUS.ACTIVE,
    });
    if (!payment) throw HttpError.notFound('Payment not found');
    return payment;
  }

  /**
   * Registro interno para el futuro sistema de pagos. No está expuesto por
   * HTTP en foundation; valida el payload y guarda el snapshot de la empresa.
   */
  async register(data, actorId = null) {
    const validation = paymentCreateSchema.validate(data ?? {});
    if (!validation.valid) {
      throw HttpError.badRequest(validation.errors?.[0]?.message ?? 'Invalid payment payload');
    }
    const input = validation.sanitized;
    const account = await usersService.findById(input.userId);
    if (!account) throw HttpError.badRequest('Invalid payment userId');
    const tenantId = account.userId ?? account.id;
    const owner = tenantId === account.id ? account : (await usersService.findById(tenantId)) ?? account;
    const status = input.status ?? PAYMENT_STATUS.PENDING;
    return this.repository.create({
      ...input,
      userId: tenantId,
      planName: input.planName ?? input.planCode,
      currency: input.currency ?? 'COP',
      status,
      method: input.method ?? PAYMENT_METHOD.NEQUI,
      paidAt: input.paidAt ?? (status === PAYMENT_STATUS.PAID ? new Date() : null),
      userSnapshot: {
        fullName: owner.fullName ?? '',
        email: owner.email ?? '',
        companyName: owner.companyName ?? owner.fullName ?? '',
      },
    }, actorId);
  }
}

module.exports = { PaymentsService, paymentsService: new PaymentsService() };
