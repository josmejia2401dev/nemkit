'use strict';

const { success, created, paginated } = require('../../internal');
const { blockedEmailService } = require('./blocked-emails.service');
const { blockedEmailCreateSchema, blockedEmailUpdateSchema } = require('./blocked-emails.validator');

const { check } = require('../../validate-request');

class BlockedEmailsController {
async listBlockedEmails(req, res, next) {
    try {
      const result = await blockedEmailService.list(req.query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

async createBlockedEmail(req, res, next) {
    try {
      const data = check(blockedEmailCreateSchema, req.body, req, res);
      if (!data) return;
      const entry = await blockedEmailService.createEntry(data, req.user.id);
      return created(res, entry, 'Correo bloqueado');
    } catch (error) {
      next(error);
    }
  }

async updateBlockedEmail(req, res, next) {
    try {
      const data = check(blockedEmailUpdateSchema, req.body, req, res);
      if (!data) return;
      const before = await blockedEmailService.findById(req.params.id);
      const entry = await blockedEmailService.updateEntry(req.params.id, data, req.user.id);
      return success(res, entry, 'Bloqueo actualizado');
    } catch (error) {
      next(error);
    }
  }

async deleteBlockedEmail(req, res, next) {
    try {
      const before = await blockedEmailService.findById(req.params.id);
      const entry = await blockedEmailService.removeEntry(req.params.id, req.user.id);
      return success(res, entry, 'Bloqueo eliminado');
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { BlockedEmailsController, blockedEmailsController: new BlockedEmailsController() };
