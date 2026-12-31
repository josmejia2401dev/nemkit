'use strict';

const { RequestContext, RECORD_STATUS, HttpError } = require('../internal');
const { employeesService } = require('../employees/employees.service');
const { usersService } = require('../users/users.service');

// Tras el guard: `id` y `userId` son la empresa; `actorId`, quien actúa.
async function scopeEmployee(req) {
  const actorId = req.user.id;
  const userId = await employeesService.resolveUserForAccount(actorId);
  const company = await usersService.findById(userId);
  if (!company || company.recordStatus !== RECORD_STATUS.ACTIVE) {
    throw HttpError.forbidden('The associated company account is unavailable');
  }

  req.user.actorId = actorId;
  req.user.id = userId;
  req.user.userId = userId;
  req.user.employeeId = actorId;
  req.user.businessType = company.businessType ?? 'retail';
  RequestContext.setUserId(actorId);
  RequestContext.setActor({ type: 'employee', id: actorId, companyId: userId, employeeId: actorId });
  RequestContext.set('scopeUserId', userId);
}

async function requireEmployee(req, _res, next) {
  try {
    if (req.user?.employeeId == null) {
      return next(HttpError.forbidden('This space is for employee accounts'));
    }

    await scopeEmployee(req);
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = { scopeEmployee, requireEmployee };
