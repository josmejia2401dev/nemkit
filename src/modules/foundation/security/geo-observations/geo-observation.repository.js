'use strict';

const { MongoRepository } = require('../../internal');
const GeoObservation = require('./geo-observation.model');

class GeoObservationRepository extends MongoRepository {
  constructor() {
    super(GeoObservation);
  }

  /** Agregados para el panel superadmin (país, fuente, evento, decisión e IPs únicas). */
  stats(filter) {
    const pipeline = this.model.aggregate([
      { $match: filter },
      {
        $facet: {
          total: [{ $count: 'value' }],
          uniqueIps: [
            { $match: { ip: { $ne: null } } },
            { $group: { _id: '$ip' } },
            { $count: 'value' },
          ],
          byCountry: [
            { $match: { country: { $ne: null } } },
            { $group: { _id: '$country', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 20 },
          ],
          byCountrySource: [
            { $match: { countrySource: { $ne: null } } },
            { $group: { _id: '$countrySource', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
          ],
          byEventType: [
            { $group: { _id: '$eventType', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
          ],
          byDecision: [
            { $group: { _id: '$decision', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
          ],
        },
      },
    ]);
    if (this.queryTimeoutMs > 0) pipeline.option({ maxTimeMS: this.queryTimeoutMs });
    return pipeline;
  }
}

module.exports = { GeoObservationRepository };
