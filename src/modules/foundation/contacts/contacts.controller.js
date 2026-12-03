'use strict';

const { success, paginated } = require('../internal');
const { contactsService: service } = require('./contacts.service');
const { listQuerySchema, optionsQuerySchema } = require('./contacts.validator');

function check(schema, data, req, res) {
  const result = schema.check(data ?? {}, req);
  if (result.errorResponse) {
    res.status(400).json(result.errorResponse);
    return null;
  }
  return result.sanitized;
}

class ContactsController {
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
}

module.exports = { ContactsController, contactsController: new ContactsController() };
