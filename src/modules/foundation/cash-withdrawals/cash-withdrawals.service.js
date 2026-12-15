'use strict';

const { BaseService, HttpError, RECORD_STATUS } = require('../internal');
const { paginationOptions } = require('../query.utils');
const { CashWithdrawalsRepository } = require('./cash-withdrawals.repository');
const {
  CASH_WITHDRAWAL_METHOD,
  CASH_WITHDRAWAL_REASON_LABELS,
} = require('../foundation.constants');

function roundMoney(value) {
  return Math.round(Number(value) * 100) / 100;
}

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const BUSINESS_UTC_OFFSET = '-05:00';

function parseRangeStart(value) {
  const date = DATE_ONLY_PATTERN.test(String(value ?? ''))
    ? new Date(`${value}T00:00:00.000${BUSINESS_UTC_OFFSET}`)
    : new Date(value);
  if (Number.isNaN(date.getTime())) throw HttpError.badRequest('Invalid date range');
  return date;
}

function parseRangeEnd(value) {
  if (DATE_ONLY_PATTERN.test(String(value ?? ''))) {
    const start = new Date(`${value}T00:00:00.000${BUSINESS_UTC_OFFSET}`);
    if (Number.isNaN(start.getTime())) throw HttpError.badRequest('Invalid date range');
    return { date: new Date(start.getTime() + 86400000), exclusive: true };
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw HttpError.badRequest('Invalid date range');
  return { date, exclusive: false };
}

class CashWithdrawalsService extends BaseService {
  constructor() {
    super(new CashWithdrawalsRepository());
    this.notFoundMessage = 'Cash withdrawal not found';
  }

  async list(userId, query = {}) {
    const { page, limit } = paginationOptions(query);
    const filter = { userId, recordStatus: RECORD_STATUS.ACTIVE };
    if (query.reason) filter.reason = query.reason;
    if (query.method) filter.method = query.method;
    if (query.from || query.to) {
      filter.date = {};
      if (query.from) filter.date.$gte = parseRangeStart(query.from);
      if (query.to) {
        const end = parseRangeEnd(query.to);
        filter.date[end.exclusive ? '$lt' : '$lte'] = end.date;
      }
    }
    return this.filterAndPaginate(filter, { page, limit, sort: { date: -1, _id: -1 } });
  }

  async summary(userId, query = {}) {
    if (!query.from || !query.to) throw HttpError.badRequest('from and to are required');
    const from = parseRangeStart(query.from);
    const end = parseRangeEnd(query.to);
    const effectiveTo = end.exclusive ? new Date(end.date.getTime() - 1) : end.date;
    if (from > effectiveTo) throw HttpError.badRequest('Invalid date range');
    const result = await this.repository.summary(userId, from, end.date, { exclusive: end.exclusive });
    const total = roundMoney(result.totals.total ?? 0);
    const count = result.totals.count ?? 0;
    return {
      totals: {
        count,
        total,
        average: count > 0 ? roundMoney(total / count) : 0,
      },
      byReason: result.byReason.map((row) => ({
        reason: row._id,
        label: CASH_WITHDRAWAL_REASON_LABELS[row._id] ?? row._id,
        count: row.count,
        total: roundMoney(row.total),
      })),
    };
  }

  async getOwned(id, userId) {
    const withdrawal = await this.findOne({ _id: id, userId, recordStatus: RECORD_STATUS.ACTIVE });
    if (!withdrawal) throw HttpError.notFound('Cash withdrawal not found');
    return withdrawal;
  }

  async create(data, userId, actor = {}) {
    return this.repository.create({
      ...data,
      userId,
      amount: roundMoney(data.amount),
      date: data.date ?? new Date(),
      method: data.method ?? CASH_WITHDRAWAL_METHOD.CASH,
      recordedById: actor.id ?? userId,
      recordedBySnapshot: { name: actor.fullName ?? actor.name ?? '' },
    }, userId);
  }

  async update(id, data, userId) {
    const withdrawal = await this.getOwned(id, userId);
    const update = { ...data };
    if (update.amount !== undefined) update.amount = roundMoney(update.amount);
    return this.updateById(withdrawal.id ?? withdrawal._id, update, userId);
  }

  async remove(id, userId) {
    const withdrawal = await this.getOwned(id, userId);
    return this.softDelete(withdrawal.id ?? withdrawal._id, userId);
  }
}

module.exports = { cashWithdrawalsService: new CashWithdrawalsService(), CashWithdrawalsService };
