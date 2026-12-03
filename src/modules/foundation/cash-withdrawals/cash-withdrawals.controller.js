'use strict';

const { success, created, paginated } = require('../internal');
const { cashWithdrawalsService: service } = require('./cash-withdrawals.service');
const {
  createSchema,
  updateSchema,
  listQuerySchema,
  summaryQuerySchema,
} = require('./cash-withdrawals.validator');

function check(schema, data, req, res) {
  const result = schema.check(data ?? {}, req);
  if (result.errorResponse) {
    res.status(400).json(result.errorResponse);
    return null;
  }
  return result.sanitized;
}

class CashWithdrawalsController {
  async list(req, res, next) {
    try {
      const query = check(listQuerySchema, req.query, req, res);
      if (!query) return;
      const result = await service.list(req.user.id, query);
      return paginated(res, result.data, result.pagination);
    } catch (error) { next(error); }
  }

  async summary(req, res, next) {
    try {
      const query = check(summaryQuerySchema, req.query, req, res);
      if (!query) return;
      return success(res, await service.summary(req.user.id, query));
    } catch (error) { next(error); }
  }

  async create(req, res, next) {
    try {
      const body = check(createSchema, req.body, req, res);
      if (!body) return;
      return created(res, await service.create(body, req.user.id, req.user));
    } catch (error) { next(error); }
  }

  async get(req, res, next) {
    try {
      return success(res, await service.getOwned(req.params.id, req.user.id));
    } catch (error) { next(error); }
  }

  async update(req, res, next) {
    try {
      const body = check(updateSchema, req.body, req, res);
      if (!body) return;
      return success(res, await service.update(req.params.id, body, req.user.id));
    } catch (error) { next(error); }
  }

  async remove(req, res, next) {
    try {
      await service.remove(req.params.id, req.user.id);
      return success(res, null, 'Cash withdrawal removed');
    } catch (error) { next(error); }
  }
}

module.exports = { CashWithdrawalsController, cashWithdrawalsController: new CashWithdrawalsController() };
