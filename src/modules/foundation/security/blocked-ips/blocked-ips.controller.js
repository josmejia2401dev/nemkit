'use strict';

const { success, created, paginated } = require('../../internal');
const { blockedIpService } = require('./blocked-ips.service');
const { blockedIpCreateSchema, blockedIpUpdateSchema } = require('./blocked-ips.validator');

const { check } = require('../../validate-request');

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
      const data = check(blockedIpCreateSchema, req.body, req, res);
      if (!data) return;
      const entry = await blockedIpService.createEntry(data, req.user.id);
      return created(res, entry, 'IP bloqueada');
    } catch (error) {
      next(error);
    }
  }

async updateBlockedIp(req, res, next) {
    try {
      const data = check(blockedIpUpdateSchema, req.body, req, res);
      if (!data) return;
      const before = await blockedIpService.findById(req.params.id);
      const entry = await blockedIpService.updateEntry(req.params.id, data, req.user.id);
      return success(res, entry, 'Bloqueo actualizado');
    } catch (error) {
      next(error);
    }
  }

async deleteBlockedIp(req, res, next) {
    try {
      const before = await blockedIpService.findById(req.params.id);
      const entry = await blockedIpService.removeEntry(req.params.id, req.user.id);
      return success(res, entry, 'Bloqueo eliminado');
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { BlockedIpsController, blockedIpsController: new BlockedIpsController() };
