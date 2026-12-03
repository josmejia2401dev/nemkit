'use strict';

const { success, created, paginated } = require('../../internal');
const { securityExceptionService } = require('./security-exception.service');
const { exceptionCreateSchema, exceptionUpdateSchema } = require('./security-exceptions.validator');
const { ADMIN_ACTION } = require('../security.constants');
const { payload, recordSecurityAction } = require('../security.audit');

class SecurityExceptionsController {
async listExceptions(req, res, next) {
    try {
      const result = await securityExceptionService.list(req.query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

async createException(req, res, next) {
    try {
      const data = payload(exceptionCreateSchema, req, res);
      if (!data) return;
      const entry = await securityExceptionService.createEntry(data, req.user.id);
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.EXCEPTION_CREATE,
        entity: 'exception',
        entityId: entry.id,
        after: entry,
      });
      return created(res, entry, 'Excepción creada');
    } catch (error) {
      next(error);
    }
  }

async updateException(req, res, next) {
    try {
      const data = payload(exceptionUpdateSchema, req, res);
      if (!data) return;
      const before = await securityExceptionService.findById(req.params.id);
      const entry = await securityExceptionService.updateEntry(req.params.id, data, req.user.id);
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.EXCEPTION_UPDATE,
        entity: 'exception',
        entityId: Number(req.params.id),
        before,
        after: entry,
      });
      return success(res, entry, 'Excepción actualizada');
    } catch (error) {
      next(error);
    }
  }

async deleteException(req, res, next) {
    try {
      const before = await securityExceptionService.findById(req.params.id);
      const entry = await securityExceptionService.removeEntry(req.params.id, req.user.id);
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.EXCEPTION_DELETE,
        entity: 'exception',
        entityId: Number(req.params.id),
        before,
      });
      return success(res, entry, 'Excepción eliminada');
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { SecurityExceptionsController, securityExceptionsController: new SecurityExceptionsController() };
