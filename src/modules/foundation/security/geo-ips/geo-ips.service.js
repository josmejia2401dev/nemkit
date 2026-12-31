'use strict';
const { escapeRegex } = require('../../query.utils');

const { BaseService, HttpError } = require('../../internal');
const { getLogger } = require('../../context');
const { GeoIpRepository } = require('./geo-ips.repository');
const {
  COUNTRY_SOURCES,
  AUDIT_EVENT_TYPES,
  REGISTRATION_DECISIONS,
} = require('../shared/security.constants');
const { normalizeAlpha2, truncate } = require('../shared/security.utils');

const EVENT_FIELDS = ['registration', 'login', 'password_reset'];
const DECISION_FIELDS = ['allowed', 'rejected', 'blocked'];

class GeoIpService extends BaseService {
  constructor(repository = new GeoIpRepository()) {
    super(repository);
    this.notFoundMessage = 'Geo IP not found';
  }

  /**
   * Inserta/actualiza el documento único de la IP. Best-effort: un fallo de
   * Mongo nunca debe romper la autenticación.
   */
  async record(attempt = {}, result = {}) {
    const ip = attempt.ip ? truncate(attempt.ip, 64) : null;
    if (!ip) return null;
    try {
      return await this.repository.recordEvent({
        ip,
        subnet: attempt.subnet ? truncate(attempt.subnet, 80) : null,
        country: normalizeAlpha2(attempt.country),
        countrySource: attempt.countrySource ? truncate(attempt.countrySource, 32) : null,
        region: attempt.region ? truncate(attempt.region, 120) : null,
        locale: attempt.locale ? truncate(attempt.locale, 35) : null,
        timezone: attempt.timezone ? truncate(attempt.timezone, 64) : null,
        eventType: attempt.eventType ?? 'registration',
        decision: result.decision ?? 'rejected',
        reasonCode: result.reasonCode ?? 'REGISTRATION_FAILED',
        requestId: attempt.requestId ? truncate(attempt.requestId, 128) : null,
      });
    } catch (error) {
      try {
        getLogger().warn('Geo IP index could not be updated', {
          error: error?.message,
          eventType: attempt.eventType ?? null,
        });
      } catch { /* logger no disponible */ }
      return null;
    }
  }

  #buildFilter(query = {}) {
    const filter = {};
    if (query.country !== undefined && query.country !== '') {
      const country = normalizeAlpha2(String(query.country));
      if (!country) throw HttpError.badRequest('country must be an ISO-3166 alpha-2 code');
      filter.country = country;
    }
    if (query.countrySource !== undefined && query.countrySource !== '') {
      if (!COUNTRY_SOURCES.includes(query.countrySource)) {
        throw HttpError.badRequest(`countrySource must be one of: ${COUNTRY_SOURCES.join(', ')}`);
      }
      filter.countrySource = query.countrySource;
    }
    if (query.lastEventType !== undefined && query.lastEventType !== '') {
      if (!AUDIT_EVENT_TYPES.includes(query.lastEventType)) {
        throw HttpError.badRequest(`lastEventType must be one of: ${AUDIT_EVENT_TYPES.join(', ')}`);
      }
      filter.lastEventType = query.lastEventType;
    }
    if (query.lastDecision !== undefined && query.lastDecision !== '') {
      if (!REGISTRATION_DECISIONS.includes(query.lastDecision)) {
        throw HttpError.badRequest(`lastDecision must be one of: ${REGISTRATION_DECISIONS.join(', ')}`);
      }
      filter.lastDecision = query.lastDecision;
    }
    if (query.ip !== undefined && query.ip !== '') {
      filter.ip = String(query.ip).trim().slice(0, 64);
    }
    if (query.from || query.to) {
      filter.lastSeenAt = {};
      if (query.from) filter.lastSeenAt.$gte = new Date(query.from);
      if (query.to) filter.lastSeenAt.$lte = new Date(query.to);
    }
    return filter;
  }

  async list(query = {}) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
    const filter = this.#buildFilter(query);
    const search = typeof query.search === 'string' && query.search.trim()
      ? { value: escapeRegex(query.search.trim()), fields: ['ip', 'country', 'reportedCountry', 'countrySource'] }
      : null;
    return this.filterAndPaginate(filter, {
      page,
      limit,
      sort: { lastSeenAt: -1 },
      ...(search ? { search } : {}),
    });
  }

  async stats(query = {}) {
    const filter = this.#buildFilter(query);
    const [result] = await this.repository.stats(filter);
    const eventTypes = result?.eventTypes?.[0] ?? {};
    const decisions = result?.decisions?.[0] ?? {};
    return {
      totalIps: result?.totalIps?.[0]?.value ?? 0,
      totalEvents: result?.totalEvents?.[0]?.value ?? 0,
      byCountry: (result?.byCountry ?? []).map((row) => ({
        value: row._id ?? null,
        ips: row.ips ?? 0,
        events: row.events ?? 0,
      })),
      byCountrySource: (result?.byCountrySource ?? []).map((row) => ({
        value: row._id ?? null,
        ips: row.ips ?? 0,
        events: row.events ?? 0,
      })),
      byEventType: EVENT_FIELDS
        .map((value) => ({ value, count: eventTypes[value] ?? 0 }))
        .filter((item) => item.count > 0),
      byDecision: DECISION_FIELDS
        .map((value) => ({ value, count: decisions[value] ?? 0 }))
        .filter((item) => item.count > 0),
    };
  }
}

module.exports = { GeoIpService, geoIpService: new GeoIpService() };
