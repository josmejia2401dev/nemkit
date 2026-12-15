'use strict';

const { success, created, paginated } = require('../internal');
const { customersService: service } = require('./customers.service');
const {
  createSchema,
  updateSchema,
  statusSchema,
  listQuerySchema,
  optionsQuerySchema,
} = require('./customers.validator');

function check(schema, data, req, res) {
  const result = schema.check(data ?? {}, req);
  if (result.errorResponse) {
    res.status(400).json(result.errorResponse);
    return null;
  }
  return result.sanitized;
}

class CustomersController {
  /** Empresa propietaria: en sesiones de empleado el JWT trae `userId` del dueño. */
  #companyUserId(req) {
    return req.user.userId ?? req.user.id;
  }

  async list(req, res, next) {
    try {
      const query = check(listQuerySchema, req.query, req, res);
      if (!query) return;
      const result = await service.list(this.#companyUserId(req), query);
      return paginated(res, result.data, result.pagination);
    } catch (error) { next(error); }
  }

  async options(req, res, next) {
    try {
      const query = check(optionsQuerySchema, req.query, req, res);
      if (!query) return;
      return success(res, await service.options(this.#companyUserId(req), query));
    } catch (error) { next(error); }
  }

  async create(req, res, next) {
    try {
      const body = check(createSchema, req.body, req, res);
      if (!body) return;
      return created(res, await service.create(body, this.#companyUserId(req)));
    } catch (error) { next(error); }
  }

  async get(req, res, next) {
    try {
      return success(res, await service.getOwned(req.params.id, this.#companyUserId(req)));
    } catch (error) { next(error); }
  }

  async update(req, res, next) {
    try {
      const body = check(updateSchema, req.body, req, res);
      if (!body) return;
      return success(res, await service.update(req.params.id, body, this.#companyUserId(req)));
    } catch (error) { next(error); }
  }

  async setStatus(req, res, next) {
    try {
      const body = check(statusSchema, req.body, req, res);
      if (!body) return;
      return success(res, await service.setStatus(req.params.id, body.status, this.#companyUserId(req)));
    } catch (error) { next(error); }
  }
}

module.exports = { CustomersController, customersController: new CustomersController() };
