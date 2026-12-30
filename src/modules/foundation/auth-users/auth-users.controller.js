'use strict';

const { success, HttpError } = require('../internal');
const { resolveClientIp } = require('../security/shared/request-context');
const {
  setSessionCookies,
  clearSessionCookies,
  readCookie,
  getSessionCookieConfig,
  assertCsrf,
} = require('../auth-session/session-cookies');
const { authService } = require('./auth-users.service');
const {
  registerSchema,
  loginSchema,
  refreshSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  resendVerificationSchema,
} = require('./auth-users.validator');

function check(schema, req, res) {
  const result = schema.check(req.body ?? {}, req);
  if (result.errorResponse) {
    res.status(400).json(result.errorResponse);
    return null;
  }
  return result.sanitized;
}

function requestPath(req) {
  return String(req.originalUrl ?? req.path ?? '').split('?')[0] || undefined;
}

function telemetryFrom(payload) {
  return {
    country: payload.country,
    countrySource: payload.countrySource,
    region: payload.region,
    locale: payload.locale,
    timezone: payload.timezone,
  };
}

function toBodyWithSession(res, result) {
  if (!result || typeof result !== 'object') return result;
  const { refreshToken, ...body } = result;
  if (refreshToken) {
    const { csrfToken } = setSessionCookies(res, { refreshToken });
    // El SPA puede estar en otro origen (Netlify → Render) y no leer la cookie
    // CSRF de la API; se transporta en el body para el double-submit.
    body.csrfToken = csrfToken;
  }
  return body;
}

class AuthController {
  constructor() { this.service = authService; }

  async register(req, res, next) {
    try {
      const payload = check(registerSchema, req, res);
      if (!payload) return;
      const result = await this.service.register(payload, this.#device(req));
      return success(res, toBodyWithSession(res, result), 'Registration successful', 201);
    } catch (err) { next(err); }
  }

  async login(req, res, next) {
    try {
      const payload = check(loginSchema, req, res);
      if (!payload) return;
      const { email, password, turnstileToken } = payload;
      const result = await this.service.login(email, password, {
        ...this.#device(req),
        ...telemetryFrom(payload),
        turnstileToken,
      });
      return success(res, toBodyWithSession(res, result), 'Login successful');
    } catch (err) { next(err); }
  }

  async refresh(req, res, next) {
    try {
      const payload = check(refreshSchema, req, res);
      if (!payload) return;
      const bodyToken = payload.refreshToken || null;
      const cookieToken = bodyToken
        ? null
        : readCookie(req, getSessionCookieConfig().refreshCookieName);
      const usedCookie = !bodyToken && Boolean(cookieToken);
      const refreshToken = bodyToken || cookieToken;
      if (!refreshToken) throw HttpError.unauthorized('Refresh token is required');
      if (usedCookie) assertCsrf(req, { usedCookie: true });

      const result = await this.service.refresh(refreshToken, this.#device(req));
      const { refreshToken: _omitted, ...body } = result ?? {};
      if (result?.refreshToken) {
        const { csrfToken } = setSessionCookies(res, { refreshToken: result.refreshToken });
        body.csrfToken = csrfToken;
      }
      return success(res, body, 'Token refreshed');
    } catch (err) { next(err); }
  }

  async logout(req, res, next) {
    try {
      const cookieToken = readCookie(req, getSessionCookieConfig().refreshCookieName);
      if (cookieToken) assertCsrf(req, { usedCookie: true });
      const audience = req.headers['x-audience'] ?? 'web';
      const result = await this.service.logout(req.user.id, req.user.jti, audience);
      clearSessionCookies(res);
      return success(res, result, 'Logged out');
    } catch (err) { next(err); }
  }

  async verifyEmail(req, res, next) {
    try {
      const payload = check(verifyEmailSchema, req, res);
      if (!payload) return;
      const result = await this.service.verifyEmail(
        payload.email,
        payload.code,
        this.#device(req),
      );
      return success(res, toBodyWithSession(res, result), 'Email verified');
    } catch (err) { next(err); }
  }

  async resendVerification(req, res, next) {
    try {
      const payload = check(resendVerificationSchema, req, res);
      if (!payload) return;
      const result = await this.service.resendVerification(payload.email);
      return success(res, result, 'Request processed');
    } catch (err) { next(err); }
  }

  async forgotPassword(req, res, next) {
    try {
      const payload = check(forgotPasswordSchema, req, res);
      if (!payload) return;
      const result = await this.service.forgotPassword(payload.email, {
        ...this.#device(req),
        ...telemetryFrom(payload),
        turnstileToken: payload.turnstileToken,
        requestPath: requestPath(req),
      });
      return success(res, result, 'Request processed');
    } catch (err) { next(err); }
  }

  async resetPassword(req, res, next) {
    try {
      const payload = check(resetPasswordSchema, req, res);
      if (!payload) return;
      const { token, newPassword, turnstileToken } = payload;
      const result = await this.service.resetPassword(token, newPassword, {
        ...this.#device(req),
        ...telemetryFrom(payload),
        turnstileToken,
        requestPath: requestPath(req),
      });
      return success(res, result, 'Password reset successful');
    } catch (err) { next(err); }
  }

  #device(req) {
    return {
      ip: resolveClientIp(req),
      requestId: req.requestId ?? null,
      userAgent: typeof req.headers['user-agent'] === 'string'
        ? req.headers['user-agent'].slice(0, 512)
        : null,
      audience: req.headers['x-audience'] ?? 'web',
    };
  }
}

module.exports = { AuthController, authController: new AuthController() };
