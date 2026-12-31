'use strict';

const { success, HttpError } = require('../internal');
const {
  setSessionCookies,
  clearSessionCookies,
  readCookie,
  getSessionCookieConfig,
  assertCsrf,
} = require('../auth-session/session-cookies');
const { requestPath, telemetryFrom, deviceInfo } = require('../auth-context');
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




const { check } = require('../validate-request');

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
      const payload = check(registerSchema, req.body, req, res);
      if (!payload) return;
      const result = await this.service.register(payload, deviceInfo(req));
      return success(res, toBodyWithSession(res, result), 'Registration successful', 201);
    } catch (err) { next(err); }
  }

  async login(req, res, next) {
    try {
      const payload = check(loginSchema, req.body, req, res);
      if (!payload) return;
      const { email, password, turnstileToken } = payload;
      const result = await this.service.login(email, password, {
        ...deviceInfo(req),
        ...telemetryFrom(payload),
        turnstileToken,
      });
      return success(res, toBodyWithSession(res, result), 'Login successful');
    } catch (err) { next(err); }
  }

  async refresh(req, res, next) {
    try {
      const payload = check(refreshSchema, req.body, req, res);
      if (!payload) return;
      const bodyToken = payload.refreshToken || null;
      const cookieToken = bodyToken
        ? null
        : readCookie(req, getSessionCookieConfig().refreshCookieName);
      const usedCookie = !bodyToken && Boolean(cookieToken);
      const refreshToken = bodyToken || cookieToken;
      if (!refreshToken) throw HttpError.unauthorized('Refresh token is required');
      if (usedCookie) assertCsrf(req, { usedCookie: true });

      const result = await this.service.refresh(refreshToken, deviceInfo(req));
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
      const result = await this.service.logout(req.user.id, req.user.jti);
      clearSessionCookies(res);
      return success(res, result, 'Logged out');
    } catch (err) { next(err); }
  }

  async verifyEmail(req, res, next) {
    try {
      const payload = check(verifyEmailSchema, req.body, req, res);
      if (!payload) return;
      const result = await this.service.verifyEmail(
        payload.email,
        payload.code,
        deviceInfo(req),
      );
      return success(res, toBodyWithSession(res, result), 'Email verified');
    } catch (err) { next(err); }
  }

  async resendVerification(req, res, next) {
    try {
      const payload = check(resendVerificationSchema, req.body, req, res);
      if (!payload) return;
      const result = await this.service.resendVerification(payload.email);
      return success(res, result, 'Request processed');
    } catch (err) { next(err); }
  }

  async forgotPassword(req, res, next) {
    try {
      const payload = check(forgotPasswordSchema, req.body, req, res);
      if (!payload) return;
      const result = await this.service.forgotPassword(payload.email, {
        ...deviceInfo(req),
        ...telemetryFrom(payload),
        turnstileToken: payload.turnstileToken,
        requestPath: requestPath(req),
      });
      return success(res, result, 'Request processed');
    } catch (err) { next(err); }
  }

  async resetPassword(req, res, next) {
    try {
      const payload = check(resetPasswordSchema, req.body, req, res);
      if (!payload) return;
      const { token, newPassword, turnstileToken } = payload;
      const result = await this.service.resetPassword(token, newPassword, {
        ...deviceInfo(req),
        ...telemetryFrom(payload),
        turnstileToken,
        requestPath: requestPath(req),
      });
      return success(res, result, 'Password reset successful');
    } catch (err) { next(err); }
  }

}

module.exports = { AuthController, authController: new AuthController() };
