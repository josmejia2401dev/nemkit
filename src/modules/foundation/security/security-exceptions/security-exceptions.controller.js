'use strict';

const { success, created, paginated } = require('../../internal');
const { securityExceptionService } = require('./security-exceptions.service');
const { exceptionCreateSchema, exceptionUpdateSchema } = require('./security-exceptions.validator');

const { check } = require('../../validate-request');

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
      const data = check(exceptionCreateSchema, req.body, req, res);
      if (!data) return;
      const entry = await securityExceptionService.createEntry(data, req.user.id);
      return created(res, entry, 'Excepción creada');
    } catch (error) {
      next(error);
    }
  }

async updateException(req, res, next) {
    try {
      const data = check(exceptionUpdateSchema, req.body, req, res);
      if (!data) return;
      const before = await securityExceptionService.findById(req.params.id);
      const entry = await securityExceptionService.updateEntry(req.params.id, data, req.user.id);
      return success(res, entry, 'Excepción actualizada');
    } catch (error) {
      next(error);
    }
  }

async deleteException(req, res, next) {
    try {
      const before = await securityExceptionService.findById(req.params.id);
      const entry = await securityExceptionService.removeEntry(req.params.id, req.user.id);
      return success(res, entry, 'Excepción eliminada');
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { SecurityExceptionsController, securityExceptionsController: new SecurityExceptionsController() };
