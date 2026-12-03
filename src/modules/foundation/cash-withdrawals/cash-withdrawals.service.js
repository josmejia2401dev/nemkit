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
      if (query.from) filter.date.$gte = new Date(query.from);
      if (query.to) filter.date.$lte = new Date(query.to);
    }
    return this.filterAndPaginate(filter, { page, limit, sort: { date: -1, _id: -1 } });
  }

  async summary(userId, query = {}) {
    if (!query.from || !query.to) throw HttpError.badRequest('from and to are required');
    const from = new Date(query.from);
    const to = new Date(query.to);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
      throw HttpError.badRequest('Invalid date range');
    }
    const result = await this.repository.summary(userId, from, to);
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
