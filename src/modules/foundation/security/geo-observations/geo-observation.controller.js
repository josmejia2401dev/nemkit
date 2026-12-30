'use strict';

const { success, paginated, validateData } = require('../../internal');
const { geoObservationService } = require('./geo-observation.service');
const { listObservationsSchema } = require('./geo-observation.validator');

function query(req, res) {
  const result = validateData(req.query ?? {}, listObservationsSchema, req);
  if (result.errorResponse) {
    res.status(400).json(result.errorResponse);
    return null;
  }
  return result.sanitized;
}

class GeoObservationController {
  async listObservations(req, res, next) {
    try {
      const q = query(req, res);
      if (!q) return;
      const result = await geoObservationService.list(q);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

  async geoStats(req, res, next) {
    try {
      const q = query(req, res);
      if (!q) return;
      return success(res, await geoObservationService.stats(q));
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { GeoObservationController, geoObservationController: new GeoObservationController() };
