'use strict';

const { success, created, paginated } = require('../../internal');
const { blockedEmailService } = require('./blocked-email.service');
const { blockedEmailCreateSchema, blockedEmailUpdateSchema } = require('./blocked-emails.validator');
const { ADMIN_ACTION } = require('../security.constants');
const { payload, recordSecurityAction } = require('../security.audit');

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
      const data = payload(blockedEmailCreateSchema, req, res);
      if (!data) return;
      const entry = await blockedEmailService.createEntry(data, req.user.id);
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.BLOCKED_EMAIL_CREATE,
        entity: 'blocked_email',
        entityId: entry.id,
        after: entry,
      });
      return created(res, entry, 'Correo bloqueado');
    } catch (error) {
      next(error);
    }
  }

async updateBlockedEmail(req, res, next) {
    try {
      const data = payload(blockedEmailUpdateSchema, req, res);
      if (!data) return;
      const before = await blockedEmailService.findById(req.params.id);
      const entry = await blockedEmailService.updateEntry(req.params.id, data, req.user.id);
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.BLOCKED_EMAIL_UPDATE,
        entity: 'blocked_email',
        entityId: Number(req.params.id),
        before,
        after: entry,
      });
      return success(res, entry, 'Bloqueo actualizado');
    } catch (error) {
      next(error);
    }
  }

async deleteBlockedEmail(req, res, next) {
    try {
      const before = await blockedEmailService.findById(req.params.id);
      const entry = await blockedEmailService.removeEntry(req.params.id, req.user.id);
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.BLOCKED_EMAIL_DELETE,
        entity: 'blocked_email',
        entityId: Number(req.params.id),
        before,
      });
      return success(res, entry, 'Bloqueo eliminado');
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { BlockedEmailsController, blockedEmailsController: new BlockedEmailsController() };
