'use strict';

const { success, paginated } = require('../../internal');
const { securityAdminLogService } = require('./security-admin-log.service');

class SecurityAdminLogController {
async listAdminLog(req, res, next) {
    try {
      const result = await securityAdminLogService.list(req.query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { SecurityAdminLogController, securityAdminLogController: new SecurityAdminLogController() };
