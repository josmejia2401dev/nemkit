'use strict';

const { success, created, paginated } = require('../internal');
const { blockedEmailService } = require('./blocked-email.service');
const { blockedIpService } = require('./blocked-ip.service');
const { registrationAuditService } = require('./registration-audit.service');
const {
  blockedEmailCreateSchema,
  blockedEmailUpdateSchema,
  blockedIpCreateSchema,
  blockedIpUpdateSchema,
} = require('./security.validator');

function payload(schema, req, res) {
  const result = schema.check(req.body ?? {}, req);
  if (result.errorResponse) {
    res.status(400).json(result.errorResponse);
    return null;
  }
  return result.sanitized;
}

class SecurityController {
  async summary(_req, res, next) {
    try {
      const [audit, blockedEmails, blockedIps] = await Promise.all([
        registrationAuditService.summary(),
        Promise.all([blockedEmailService.countActive(), blockedEmailService.countAll()]),
        Promise.all([blockedIpService.countActive(), blockedIpService.countAll()]),
      ]);
      return success(res, {
        ...audit,
        blockedEmails: { active: blockedEmails[0], total: blockedEmails[1] },
        blockedIps: { active: blockedIps[0], total: blockedIps[1] },
      });
    } catch (error) {
      next(error);
    }
  }

  async listRegistrations(req, res, next) {
    try {
      const result = await registrationAuditService.list(req.query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

  async getRegistration(req, res, next) {
    try {
      return success(res, await registrationAuditService.getDetail(req.params.id));
    } catch (error) {
      next(error);
    }
  }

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
      return created(res, await blockedEmailService.createEntry(data, req.user.id), 'Correo bloqueado');
    } catch (error) {
      next(error);
    }
  }

  async updateBlockedEmail(req, res, next) {
    try {
      const data = payload(blockedEmailUpdateSchema, req, res);
      if (!data) return;
      return success(res, await blockedEmailService.updateEntry(req.params.id, data, req.user.id), 'Bloqueo actualizado');
    } catch (error) {
      next(error);
    }
  }

  async deleteBlockedEmail(req, res, next) {
    try {
      return success(res, await blockedEmailService.removeEntry(req.params.id, req.user.id), 'Bloqueo eliminado');
    } catch (error) {
      next(error);
    }
  }

  async listBlockedIps(req, res, next) {
    try {
      const result = await blockedIpService.list(req.query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

  async createBlockedIp(req, res, next) {
    try {
      const data = payload(blockedIpCreateSchema, req, res);
      if (!data) return;
      return created(res, await blockedIpService.createEntry(data, req.user.id), 'IP bloqueada');
    } catch (error) {
      next(error);
    }
  }

  async updateBlockedIp(req, res, next) {
    try {
      const data = payload(blockedIpUpdateSchema, req, res);
      if (!data) return;
      return success(res, await blockedIpService.updateEntry(req.params.id, data, req.user.id), 'Bloqueo actualizado');
    } catch (error) {
      next(error);
    }
  }

  async deleteBlockedIp(req, res, next) {
    try {
      return success(res, await blockedIpService.removeEntry(req.params.id, req.user.id), 'Bloqueo eliminado');
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { SecurityController, securityController: new SecurityController() };
