'use strict';

const { success, paginated } = require('../../internal');
const { geoIpService } = require('./geo-ips.service');
const { listGeoIpsSchema } = require('./geo-ips.validator');

function query(req, res) {
  const result = listGeoIpsSchema.check(req.query ?? {}, req);
  if (result.errorResponse) {
    res.status(400).json(result.errorResponse);
    return null;
  }
  return result.sanitized;
}

class GeoIpController {
  async listIps(req, res, next) {
    try {
      const q = query(req, res);
      if (!q) return;
      const result = await geoIpService.list(q);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

  async geoStats(req, res, next) {
    try {
      const q = query(req, res);
      if (!q) return;
      return success(res, await geoIpService.stats(q));
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { GeoIpController, geoIpController: new GeoIpController() };
