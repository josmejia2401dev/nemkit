'use strict';

const { success, created, paginated } = require('../internal');
const { suppliersService: service } = require('./suppliers.service');
const {
  createSchema,
  updateSchema,
  statusSchema,
  listQuerySchema,
  optionsQuerySchema,
} = require('./suppliers.validator');

function check(schema, data, req, res) {
  const result = schema.check(data ?? {}, req);
  if (result.errorResponse) {
    res.status(400).json(result.errorResponse);
    return null;
  }
  return result.sanitized;
}

class SuppliersController {
  async list(req, res, next) {
    try {
      const query = check(listQuerySchema, req.query, req, res);
      if (!query) return;
      const result = await service.list(req.user.id, query);
      return paginated(res, result.data, result.pagination);
    } catch (error) { next(error); }
  }

  async options(req, res, next) {
    try {
      const query = check(optionsQuerySchema, req.query, req, res);
      if (!query) return;
      return success(res, await service.options(req.user.id, query));
    } catch (error) { next(error); }
  }

  async create(req, res, next) {
    try {
      const body = check(createSchema, req.body, req, res);
      if (!body) return;
      return created(res, await service.create(body, req.user.id));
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

  async setStatus(req, res, next) {
    try {
      const body = check(statusSchema, req.body, req, res);
      if (!body) return;
      return success(res, await service.setStatus(req.params.id, body.status, req.user.id));
    } catch (error) { next(error); }
  }
}

module.exports = { SuppliersController, suppliersController: new SuppliersController() };
