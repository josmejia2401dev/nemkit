'use strict';

const { RequestContext, RECORD_STATUS, HttpError } = require('../internal');
const { usersService } = require('../users/users.service');
const { scopeEmployee } = require('./employees.middleware');

// Tras el guard: `id` y `userId` son la empresa; `actorId`, quien actúa.
async function scopeCompany(req) {
  const actorId = req.user.id;
  const account = await usersService.findById(actorId);
  if (!account || account.recordStatus !== RECORD_STATUS.ACTIVE) {
    throw HttpError.forbidden('This user account is inactive');
  }

  const userId = account.userId ?? actorId;
  req.user.actorId = actorId;
  req.user.id = userId;
  req.user.userId = userId;
  req.user.roles = account.roles ?? [];
  req.user.employeeId = null;
  req.user.businessType = account.businessType ?? 'retail';
  RequestContext.setUserId(actorId);
  RequestContext.setActor({ type: 'company', id: actorId, companyId: userId, employeeId: null });
  RequestContext.set('scopeUserId', userId);
}

async function requireCompany(req, _res, next) {
  try {
    if (req.user?.employeeId != null || (req.user?.roles ?? []).includes('SUPERADMIN')) {
      return next(HttpError.forbidden('This space is for company accounts'));
    }

    await scopeCompany(req);
    return next();
  } catch (error) {
    return next(error);
  }
}

async function requireCompanyOrSuperAdmin(req, _res, next) {
  if (req.user?.employeeId == null && (req.user?.roles ?? []).includes('SUPERADMIN')) {
    RequestContext.setUserId(req.user.id);
    RequestContext.setActor({ type: 'superadmin', id: req.user.id, companyId: null, employeeId: null });
    return next();
  }

  return requireCompany(req, _res, next);
}

/**
 * Cuenta de empresa activa: dueño o empleado activo, acotado al dueño de la
 * empresa en `req.user.id`. Para recursos compartidos de solo lectura o
 * selectores operativos (p. ej. opciones de empleados), sin acceso a gestión.
 */
async function requireCompanyMember(req, _res, next) {
  try {
    if ((req.user?.roles ?? []).includes('SUPERADMIN')) {
      return next(HttpError.forbidden('This space is for company accounts'));
    }

    if (req.user?.employeeId != null) {
      await scopeEmployee(req);
    } else {
      await scopeCompany(req);
    }

    return next();
  } catch (error) {
    return next(error);
  }
}

async function requireCompanyAdmin(req, _res, next) {
  try {
    if ((req.user?.roles ?? []).includes('SUPERADMIN')) {
      return next(HttpError.forbidden('This space is for company administrators'));
    }

    if (req.user?.employeeId != null) {
      if (!(req.user?.roles ?? []).includes('ADMIN')) {
        return next(HttpError.forbidden('Company administrator access required'));
      }

      await scopeEmployee(req);
      return next();
    }

    await scopeCompany(req);
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  scopeCompany,
  requireCompany,
  requireCompanyOrSuperAdmin,
  requireCompanyMember,
  requireCompanyAdmin,
};
