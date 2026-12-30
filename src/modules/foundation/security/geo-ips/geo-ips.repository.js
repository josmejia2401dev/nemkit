'use strict';

const { MongoRepository } = require('../../internal');
const GeoIp = require('./geo-ips.model');

const MANUAL_DEFAULT = {
  active: false,
  country: null,
  region: null,
  notes: null,
  updatedBy: null,
  updatedAt: null,
};

function orExisting(value, field) {
  if (value !== undefined && value !== null && value !== '') return value;
  return { $ifNull: [field, null] };
}

class GeoIpRepository extends MongoRepository {
  constructor() {
    super(GeoIp);
  }

  /**
   * Upsert atómico por IP. Un documento por IP; actualiza país efectivo,
   * reportado, contadores e histórico compacto de cambios.
   */
  async recordEvent(data) {
    const now = new Date();
    const hasCountry = Boolean(data.country);
    const hasRegion = Boolean(data.region);
    const eventKey = ['registration', 'login', 'password_reset'].includes(data.eventType)
      ? data.eventType
      : 'registration';
    const decisionKey = ['allowed', 'rejected', 'blocked'].includes(data.decision)
      ? data.decision
      : 'rejected';
    const countInc = (field, key) => ({
      $add: [{ $ifNull: [`$events.${field}`, 0] }, key === field ? 1 : 0],
    });
    const decisionInc = (field, key) => ({
      $add: [{ $ifNull: [`$decisions.${field}`, 0] }, key === field ? 1 : 0],
    });

    const manualActiveExpr = {
      $eq: [{ $ifNull: ['$manualOverride.active', false] }, true],
    };

    const changeCondition = hasCountry
      ? {
        $and: [
          { $ne: [{ $ifNull: ['$reportedCountry', null] }, null] },
          { $ne: ['$reportedCountry', data.country] },
        ],
      }
      : null;

    const nextReportedCountry = hasCountry
      ? data.country
      : { $ifNull: ['$reportedCountry', null] };
    const nextReportedSource = hasCountry
      ? (data.countrySource ?? 'client')
      : orExisting(null, '$reportedCountrySource');
    const nextReportedRegion = hasRegion
      ? data.region
      : orExisting(null, '$reportedRegion');

    const effectiveCountry = hasCountry
      ? {
        $ifNull: [
          {
            $cond: [
              manualActiveExpr,
              orExisting(null, '$country'),
              data.country,
            ],
          },
          null,
        ],
      }
      : orExisting(null, '$country');

    const effectiveSource = hasCountry
      ? {
        $ifNull: [
          {
            $cond: [
              manualActiveExpr,
              orExisting(null, '$countrySource'),
              data.countrySource ?? 'client',
            ],
          },
          null,
        ],
      }
      : orExisting(null, '$countrySource');

    const effectiveRegion = {
      $ifNull: [
        {
          $cond: [
            manualActiveExpr,
            orExisting(null, '$region'),
            nextReportedRegion,
          ],
        },
        null,
      ],
    };

    const set = {
      ip: data.ip,
      subnet: orExisting(data.subnet, '$subnet'),
      country: effectiveCountry,
      countrySource: effectiveSource,
      reportedCountry: nextReportedCountry,
      reportedCountrySource: nextReportedSource,
      reportedRegion: nextReportedRegion,
      region: effectiveRegion,
      locale: orExisting(data.locale, '$locale'),
      timezone: orExisting(data.timezone, '$timezone'),
      firstSeenAt: { $ifNull: ['$firstSeenAt', now] },
      lastSeenAt: now,
      seenCount: { $add: [{ $ifNull: ['$seenCount', 0] }, 1] },
      events: {
        registration: countInc('registration', eventKey),
        login: countInc('login', eventKey),
        password_reset: countInc('password_reset', eventKey),
      },
      decisions: {
        allowed: decisionInc('allowed', decisionKey),
        rejected: decisionInc('rejected', decisionKey),
        blocked: decisionInc('blocked', decisionKey),
      },
      previousCountry: changeCondition
        ? { $cond: [changeCondition, '$reportedCountry', { $ifNull: ['$previousCountry', null] }] }
        : { $ifNull: ['$previousCountry', null] },
      countryChangedAt: changeCondition
        ? { $cond: [changeCondition, now, { $ifNull: ['$countryChangedAt', null] }] }
        : { $ifNull: ['$countryChangedAt', null] },
      countryChangeCount: changeCondition
        ? {
          $cond: [
            changeCondition,
            { $add: [{ $ifNull: ['$countryChangeCount', 0] }, 1] },
            { $ifNull: ['$countryChangeCount', 0] },
          ],
        }
        : { $ifNull: ['$countryChangeCount', 0] },
      lastEventType: data.eventType ?? { $ifNull: ['$lastEventType', null] },
      lastDecision: data.decision ?? { $ifNull: ['$lastDecision', null] },
      lastReasonCode: data.reasonCode ?? { $ifNull: ['$lastReasonCode', null] },
      lastRequestId: orExisting(data.requestId, '$lastRequestId'),
      manualOverride: { $ifNull: ['$manualOverride', MANUAL_DEFAULT] },
      createdAt: { $ifNull: ['$createdAt', now] },
      updatedAt: now,
    };

    const pipeline = [{ $set: set }];
    const execute = () => this.model.updateOne(
      { ip: data.ip },
      pipeline,
      { upsert: true, updatePipeline: true },
    ).setOptions({
      maxTimeMS: this.queryTimeoutMs > 0 ? this.queryTimeoutMs : undefined,
    });

    try {
      return await execute();
    } catch (error) {
      // Dos primeros eventos concurrentes de la misma IP pueden chocar con el
      // índice único; el segundo reintento encuentra el documento ya creado.
      if (error?.code === 11000) return execute();
      throw error;
    }
  }

  /** Agregados por país/fuente/evento/decisión sobre el índice por IP. */
  stats(filter) {
    const pipeline = this.model.aggregate([
      { $match: filter },
      {
        $facet: {
          totalIps: [{ $count: 'value' }],
          totalEvents: [{ $group: { _id: null, value: { $sum: '$seenCount' } } }],
          byCountry: [
            { $match: { country: { $ne: null } } },
            { $group: { _id: '$country', ips: { $sum: 1 }, events: { $sum: '$seenCount' } } },
            { $sort: { events: -1, ips: -1 } },
            { $limit: 20 },
          ],
          byCountrySource: [
            { $match: { countrySource: { $ne: null } } },
            { $group: { _id: '$countrySource', ips: { $sum: 1 }, events: { $sum: '$seenCount' } } },
            { $sort: { events: -1, ips: -1 } },
          ],
          eventTypes: [
            {
              $group: {
                _id: null,
                registration: { $sum: { $ifNull: ['$events.registration', 0] } },
                login: { $sum: { $ifNull: ['$events.login', 0] } },
                password_reset: { $sum: { $ifNull: ['$events.password_reset', 0] } },
              },
            },
          ],
          decisions: [
            {
              $group: {
                _id: null,
                allowed: { $sum: { $ifNull: ['$decisions.allowed', 0] } },
                rejected: { $sum: { $ifNull: ['$decisions.rejected', 0] } },
                blocked: { $sum: { $ifNull: ['$decisions.blocked', 0] } },
              },
            },
          ],
        },
      },
    ]);
    if (this.queryTimeoutMs > 0) pipeline.option({ maxTimeMS: this.queryTimeoutMs });
    return pipeline;
  }
}

module.exports = { GeoIpRepository };
