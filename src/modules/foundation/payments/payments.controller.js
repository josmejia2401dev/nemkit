'use strict';

const { success, paginated } = require('../internal');
const { paymentsService } = require('./payments.service');
const { listQuerySchema, paymentIdSchema } = require('./payments.validator');

function check(schema, data, req, res) {
  const result = schema.check(data ?? {}, req);
  if (result.errorResponse) {
    res.status(400).json(result.errorResponse);
    return null;
  }
  return result.sanitized;
}

function tenantId(req) {
  return req.user?.userId ?? req.user?.id;
}

class PaymentsController {
  async instructions(req, res, next) {
    try {
      return success(res, paymentsService.getInstructions(req.user));
    } catch (error) {
      next(error);
    }
  }

  async listMine(req, res, next) {
    try {
      const query = check(listQuerySchema, req.query, req, res);
      if (!query) return;
      const result = await paymentsService.listMine(tenantId(req), query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

  async getMine(req, res, next) {
    try {
      const params = check(paymentIdSchema, req.params, req, res);
      if (!params) return;
      return success(res, await paymentsService.getMine(params.id, tenantId(req)));
    } catch (error) {
      next(error);
    }
  }

  async listAll(req, res, next) {
    try {
      const query = check(listQuerySchema, req.query, req, res);
      if (!query) return;
      const result = await paymentsService.listAll(query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

  async getAny(req, res, next) {
    try {
      const params = check(paymentIdSchema, req.params, req, res);
      if (!params) return;
      return success(res, await paymentsService.getAny(params.id));
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { PaymentsController, paymentsController: new PaymentsController() };
