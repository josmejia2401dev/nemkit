'use strict';

const { success } = require('../internal');
const { resolveClientIp } = require('../security/shared/request-context');
const { profileService } = require('./users-profile.service');
const { profileSchema, passwordSchema } = require('./users-profile.validator');

class ProfileController {
  async get(req, res, next) {
    try {
      return success(res, await profileService.get(req.user.id));
    } catch (error) {
      next(error);
    }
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
      if (!Object.keys(sanitized).length) {
        return res.status(400).json({
          success: false,
          error: 'Validation Error',
          message: 'Provide at least one field to update',
          metadata: { requestId: req.requestId ?? null },
        });
      }
      return success(res, await profileService.update(req.user.id, sanitized), 'Profile updated');
    } catch (error) {
      next(error);
    }
  }

  async changePassword(req, res, next) {
    try {
      const { errorResponse, sanitized } = passwordSchema.check(req.body ?? {}, req);
      if (errorResponse) return res.status(400).json(errorResponse);
      await profileService.changePassword(
        req.user.id,
        sanitized.currentPassword,
        sanitized.newPassword,
        this.#device(req, sanitized.turnstileToken),
      );
      return success(res, null, 'Password changed successfully');
    } catch (error) {
      next(error);
    }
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

module.exports = { ProfileController, profileController: new ProfileController() };
