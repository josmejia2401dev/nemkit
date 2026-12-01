'use strict';

const { BaseService } = require('../internal');
const { getLogger } = require('../context');
const { SecurityAdminLogRepository } = require('./security-admin-log.repository');

const MAX_SNAPSHOT = 4000;

function snapshot(value) {
  if (value === undefined || value === null) return null;
  try {
    const text = JSON.stringify(value);
    return text.length > MAX_SNAPSHOT ? `${text.slice(0, MAX_SNAPSHOT - 1)}…` : text;
  } catch {
    return null;
  }
}

class SecurityAdminLogService extends BaseService {
  constructor() {
    super(new SecurityAdminLogRepository());
  }

  /** Registra un cambio del panel. Nunca debe romper la operación original. */
  async record({ actorId, action, entity, entityId = null, before = null, after = null, ip = null, userAgent = null }) {
    try {
      return await this.create({
        actorId,
        action,
        entity,
        entityId,
        before: snapshot(before),
        after: snapshot(after),
        ip,
        userAgent,
      });
    } catch (error) {
      try {
        getLogger().warn('Security admin log could not be stored', { error: error?.message });
      } catch { /* logger no disponible */ }
      return null;
    }
  }

  async list(query = {}) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
    const filter = {};
    if (query.action) filter.action = String(query.action).slice(0, 64);
    if (query.entity) filter.entity = String(query.entity).slice(0, 48);
    if (query.actorId) filter.actorId = Number(query.actorId);
    if (query.from || query.to) {
      filter.createdAt = {
        ...(query.from ? { $gte: new Date(query.from) } : {}),
        ...(query.to ? { $lte: new Date(query.to) } : {}),
      };
    }
    return this.filterAndPaginate(filter, { page, limit, sort: { createdAt: -1 } });
  }
}

module.exports = { SecurityAdminLogService, securityAdminLogService: new SecurityAdminLogService() };
