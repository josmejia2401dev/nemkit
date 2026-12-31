'use strict';

const { RequestContext, HttpError } = require('../internal');

function requireSuperAdmin(req, _res, next) {
  if (!(req.user?.roles ?? []).includes('SUPERADMIN')) {
    return next(HttpError.forbidden('Super admin access required'));
  }

  RequestContext.setUserId(req.user.id);
  RequestContext.setActor({ type: 'superadmin', id: req.user.id, companyId: null, employeeId: null });
  return next();
}

module.exports = { requireSuperAdmin };
