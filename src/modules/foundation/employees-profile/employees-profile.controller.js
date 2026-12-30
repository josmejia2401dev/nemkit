'use strict';

const { success } = require('../internal');
const { resolveClientIp } = require('../security/shared/request-context');
const { employeesProfileService } = require('./employees-profile.service');
const { profileSchema, passwordSchema } = require('./employees-profile.validator');

/**
 * El empleado autenticado opera sobre SU registro. Bajo el middleware de
 * empleado, `req.user.actorId` es el id real del empleado (req.user.id es el
 * empresa para el dominio).
 */
class EmployeesProfileController {
  async get(req, res, next) {
    try {
      return success(res, await employeesProfileService.get(req.user.actorId));
    } catch (error) { next(error); }
  }

  async update(req, res, next) {
    try {
      if (Object.prototype.hasOwnProperty.call(req.body ?? {}, 'email')) {
        return res.status(400).json({
          success: false,
          error: 'Validation Error',
          message: 'Email cannot be changed from profile',
          metadata: { requestId: req.requestId ?? null },
        });
      }
      const { errorResponse, sanitized } = profileSchema.check(req.body ?? {}, req);
      if (errorResponse) return res.status(400).json(errorResponse);
      return success(res, await employeesProfileService.update(req.user.actorId, sanitized), 'Profile updated');
    } catch (error) { next(error); }
  }

  async changePassword(req, res, next) {
    try {
      const { errorResponse, sanitized } = passwordSchema.check(req.body ?? {}, req);
      if (errorResponse) return res.status(400).json(errorResponse);
      await employeesProfileService.changePassword(
        req.user.actorId,
        sanitized.currentPassword,
        sanitized.newPassword,
        this.#device(req, sanitized.turnstileToken),
      );
      return success(res, null, 'Password changed successfully');
    } catch (error) { next(error); }
  }

  #device(req, turnstileToken) {
    return {
      ip: resolveClientIp(req),
      userAgent: typeof req.headers['user-agent'] === 'string'
        ? req.headers['user-agent'].slice(0, 512)
        : null,
      requestPath: String(req.originalUrl ?? req.path ?? '').split('?')[0] || undefined,
      turnstileToken,
    };
  }
}

module.exports = { EmployeesProfileController, employeesProfileController: new EmployeesProfileController() };
