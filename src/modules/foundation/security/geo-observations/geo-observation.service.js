'use strict';

const { BaseService, HttpError } = require('../../internal');
const { getLogger } = require('../../context');
const { GeoObservationRepository } = require('./geo-observation.repository');
const {
  COUNTRY_SOURCES,
  AUDIT_EVENT_TYPES,
  REGISTRATION_DECISIONS,
} = require('../security.constants');
const { normalizeCountryCode, truncate } = require('../security.utils');

function pick(items) {
  return (items ?? []).map((item) => ({ value: item._id ?? null, count: item.count ?? 0 }));
}

class GeoObservationService extends BaseService {
  constructor(repository = new GeoObservationRepository()) {
    super(repository);
    this.notFoundMessage = 'Geo observation not found';
  }

  /**
   * Registra una observación geográfica best-effort. Un fallo de Mongo nunca
   * debe romper el flujo de autenticación.
   */
  async record(attempt = {}, result = {}) {
    try {
      return await this.create({
        ip: attempt.ip ? truncate(attempt.ip, 64) : null,
        subnet: attempt.subnet ? truncate(attempt.subnet, 80) : null,
        country: normalizeCountryCode(attempt.country),
        countrySource: attempt.countrySource
          ? truncate(attempt.countrySource, 32)
          : null,
        region: attempt.region ? truncate(attempt.region, 120) : null,
        locale: attempt.locale ? truncate(attempt.locale, 35) : null,
        timezone: attempt.timezone ? truncate(attempt.timezone, 64) : null,
        eventType: attempt.eventType ?? 'registration',
        decision: result.decision ?? 'rejected',
        reasonCode: result.reasonCode ?? 'REGISTRATION_FAILED',
        requestId: attempt.requestId ? truncate(attempt.requestId, 128) : null,
        userId: result.userId ?? attempt.userId ?? null,
      }, result.userId ?? null);
    } catch (error) {
      try {
        getLogger().warn('Geo observation could not be stored', {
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
      const country = normalizeCountryCode(String(query.country));
      if (!country) throw HttpError.badRequest('country must be an ISO-3166 alpha-2 code');
      filter.country = country;
    }
    if (query.countrySource !== undefined && query.countrySource !== '') {
      if (!COUNTRY_SOURCES.includes(query.countrySource)) {
        throw HttpError.badRequest(`countrySource must be one of: ${COUNTRY_SOURCES.join(', ')}`);
      }
      filter.countrySource = query.countrySource;
    }
    if (query.eventType !== undefined && query.eventType !== '') {
      if (!AUDIT_EVENT_TYPES.includes(query.eventType)) {
        throw HttpError.badRequest(`eventType must be one of: ${AUDIT_EVENT_TYPES.join(', ')}`);
      }
      filter.eventType = query.eventType;
    }
    if (query.decision !== undefined && query.decision !== '') {
      if (!REGISTRATION_DECISIONS.includes(query.decision)) {
        throw HttpError.badRequest(`decision must be one of: ${REGISTRATION_DECISIONS.join(', ')}`);
      }
      filter.decision = query.decision;
    }
    if (query.requestId !== undefined && query.requestId !== '') {
      filter.requestId = String(query.requestId).trim().slice(0, 128);
    }
    if (query.userId !== undefined && query.userId !== '') {
      const userId = Number(query.userId);
      if (!Number.isFinite(userId)) throw HttpError.badRequest('userId must be a number');
      filter.userId = userId;
    }
    if (query.from || query.to) {
      filter.createdAt = {};
      if (query.from) filter.createdAt.$gte = new Date(query.from);
      if (query.to) filter.createdAt.$lte = new Date(query.to);
    }
    return filter;
  }

  async list(query = {}) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
    const filter = this.#buildFilter(query);
    const search = typeof query.search === 'string' && query.search.trim()
      ? { value: query.search.trim(), fields: ['ip', 'country', 'countrySource', 'requestId'] }
      : null;
    return this.filterAndPaginate(filter, {
      page,
      limit,
      sort: { createdAt: -1 },
      ...(search ? { search } : {}),
    });
  }

  async stats(query = {}) {
    const filter = this.#buildFilter(query);
    const [result] = await this.repository.stats(filter);
    return {
      total: result?.total?.[0]?.value ?? 0,
      uniqueIps: result?.uniqueIps?.[0]?.value ?? 0,
      byCountry: pick(result?.byCountry),
      byCountrySource: pick(result?.byCountrySource),
      byEventType: pick(result?.byEventType),
      byDecision: pick(result?.byDecision),
    };
  }
}

module.exports = { GeoObservationService, geoObservationService: new GeoObservationService() };
