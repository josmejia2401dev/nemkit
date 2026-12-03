'use strict';

const { success, created, paginated } = require('../../internal');
const { blockedIpService } = require('./blocked-ip.service');
const { blockedIpCreateSchema, blockedIpUpdateSchema } = require('./blocked-ips.validator');
const { ADMIN_ACTION } = require('../security.constants');
const { payload, recordSecurityAction } = require('../security.audit');

class BlockedIpsController {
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
      const entry = await blockedIpService.createEntry(data, req.user.id);
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.BLOCKED_IP_CREATE,
        entity: 'blocked_ip',
        entityId: entry.id,
        after: entry,
      });
      return created(res, entry, 'IP bloqueada');
    } catch (error) {
      next(error);
    }
  }

async updateBlockedIp(req, res, next) {
    try {
      const data = payload(blockedIpUpdateSchema, req, res);
      if (!data) return;
      const before = await blockedIpService.findById(req.params.id);
      const entry = await blockedIpService.updateEntry(req.params.id, data, req.user.id);
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.BLOCKED_IP_UPDATE,
        entity: 'blocked_ip',
        entityId: Number(req.params.id),
        before,
        after: entry,
      });
      return success(res, entry, 'Bloqueo actualizado');
    } catch (error) {
      next(error);
    }
  }

async deleteBlockedIp(req, res, next) {
    try {
      const before = await blockedIpService.findById(req.params.id);
      const entry = await blockedIpService.removeEntry(req.params.id, req.user.id);
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.BLOCKED_IP_DELETE,
        entity: 'blocked_ip',
        entityId: Number(req.params.id),
        before,
      });
      return success(res, entry, 'Bloqueo eliminado');
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { BlockedIpsController, blockedIpsController: new BlockedIpsController() };
