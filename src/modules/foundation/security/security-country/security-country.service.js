'use strict';
const { escapeRegex } = require('../../query.utils');

const { BaseService, HttpError, RECORD_STATUS } = require('../../internal');
const { SecurityCountryRepository } = require('./security-country.repository');
const { BLOCK_STATUS, BLOCK_STATUSES } = require('../shared/security.constants');
const { invalidateSecurityConfig } = require('../config/security.config');
const { remembered, invalidate, invalidatePrefix, queryHash } = require('../../runtime-cache');
const {
  normalizeCountryCode,
  countryName,
  countryCatalog,
} = require('./security-country.catalog');

const MAX_BULK = 250;

class SecurityCountryService extends BaseService {
  constructor() {
    super(new SecurityCountryRepository());
    this.notFoundMessage = 'Allowed country not found';
  }

  async list(query = {}) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
    const filter = {};
    if (query.status !== undefined) {
      if (!BLOCK_STATUSES.includes(query.status)) {
        throw HttpError.badRequest(`status must be one of: ${BLOCK_STATUSES.join(', ')}`);
      }
      filter.status = query.status;
    }
    const search = typeof query.search === 'string' && query.search.trim()
      ? { value: escapeRegex(query.search.trim()), fields: ['code', 'name', 'notes'] }
      : null;

    const key = `security:countries:list:${queryHash({ page, limit, filter, search })}`;
    return remembered(key, 30_000, () => this.filterAndPaginate(
      filter,
      { page, limit, sort: { code: 1 }, search },
    ));
  }

  /** Catálogo completo con los países ya permitidos. */
  async catalog() {
    return remembered('security:countries:catalog', 5 * 60_000, async () => {
      const configured = await this.repository.configuredCodes();
      const byCode = new Map(configured.map((item) => [item.code, item]));
      return countryCatalog().map((item) => {
        const rule = byCode.get(item.code);
        return {
          ...item,
          configured: Boolean(rule),
          status: rule?.status ?? null,
        };
      });
    });
  }

  /**
   * Permite países. Acepta un código o una lista; es idempotente para que el
   * admin pueda pegar varios países sin preocuparse por duplicados.
   */
  async createMany(payload = {}, userId = null) {
    const codes = this.#normalizeCodes(payload);
    if (!codes.length) throw HttpError.badRequest('At least one country code is required');

    const status = payload.status ?? BLOCK_STATUS.ACTIVE;
    if (!BLOCK_STATUSES.includes(status)) {
      throw HttpError.badRequest(`status must be one of: ${BLOCK_STATUSES.join(', ')}`);
    }

    const result = { created: 0, updated: 0, countries: [] };
    for (const code of codes) {
      const existing = await this.repository.findOne({
        code,
        recordStatus: RECORD_STATUS.ACTIVE,
      });
      const data = {
        code,
        name: countryName(code),
        status,
      };
      if (payload.notes !== undefined) {
        data.notes = String(payload.notes).slice(0, 300);
      }
      if (existing) {
        const updated = await this.updateById(existing.id, data, userId);
        result.updated += 1;
        result.countries.push(updated);
      } else {
        const created = await this.create({ ...data, source: 'manual' }, userId);
        result.created += 1;
        result.countries.push(created);
      }
    }

    invalidateSecurityConfig();
    this.#invalidate();
    return result;
  }

  async updateEntry(id, data = {}, userId = null) {
    const update = {};
    if (data.status !== undefined) {
      if (!BLOCK_STATUSES.includes(data.status)) {
        throw HttpError.badRequest(`status must be one of: ${BLOCK_STATUSES.join(', ')}`);
      }
      update.status = data.status;
    }
    if (data.notes !== undefined) update.notes = String(data.notes ?? '').slice(0, 300);
    if (!Object.keys(update).length) return this.findById(id);

    const updated = await this.updateById(id, update, userId);
    if (!updated) throw HttpError.notFound(this.notFoundMessage);
    invalidateSecurityConfig();
    this.#invalidate();
    return updated;
  }

  /** Activa o inactiva países ya permitidos. */
  async bulk(payload = {}, userId = null) {
    const ids = Array.isArray(payload.ids) ? payload.ids.map(Number).filter(Boolean) : [];
    if (!ids.length) throw HttpError.badRequest('ids is required');
    const operation = payload.operation;
    const update = {
      enable: { status: BLOCK_STATUS.ACTIVE },
      disable: { status: BLOCK_STATUS.INACTIVE },
    }[operation];
    if (!update) throw HttpError.badRequest('operation must be one of: enable, disable');

    const result = await this.updateMany({ _id: { $in: ids } }, update, userId);
    invalidateSecurityConfig();
    this.#invalidate();
    return result;
  }

  async removeEntry(id, userId = null) {
    const deleted = await this.softDelete(id, userId);
    if (!deleted) throw HttpError.notFound(this.notFoundMessage);
    invalidateSecurityConfig();
    this.#invalidate();
    return deleted;
  }

  #invalidate() {
    invalidatePrefix('security:countries:');
    invalidate('security:settings');
  }

  #normalizeCodes(payload) {
    const raw = Array.isArray(payload.codes)
      ? payload.codes
      : [payload.code, payload.codes]
        .filter((value) => value !== undefined && value !== null)
        .flatMap((value) => String(value).split(/[\s,;]+/));
    const normalized = raw
      .map((value) => normalizeCountryCode(value))
      .filter(Boolean);
    const unique = [...new Set(normalized)];
    if (unique.length > MAX_BULK) throw HttpError.badRequest(`At most ${MAX_BULK} countries per request`);
    return unique;
  }
}

module.exports = { SecurityCountryService, securityCountryService: new SecurityCountryService() };
