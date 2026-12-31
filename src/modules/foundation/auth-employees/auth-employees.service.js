'use strict';

const crypto = require('crypto');
const { HttpError, comparePassword, sha256, validatePassword, metricsRegistry } = require('../internal');
const { getJwtManager } = require('../context');
const { employeesService } = require('../employees/employees.service');
const { usersService } = require('../users/users.service');
const { tokensService } = require('../tokens/tokens.service');
const { blockedEmailService } = require('../security/blocked-emails/blocked-emails.service');
const { sendPasswordResetEmail } = require('../auth-reset/password-reset.email');
const { blockedIpService } = require('../security/blocked-ips/blocked-ips.service');
const { registrationSecurity: accessSecurity } = require('../security/guards/registration-security.service');
const { passwordResetSecurity } = require('../security/guards/password-reset-security');
const { attemptContext } = require('../auth-context');
const { normalizeEmail, emailDomain } = require('../security/shared/security.utils');
const { EMPLOYEE_ROLE_TO_USER_ROLES, EMPLOYEE_STATUS } = require('../foundation.constants');
const { logEvent } = require('../event-log');

const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

/**
 * Autenticación de EMPLEADOS (colección propia, separada de las empresas).
 * El token marca `type: 'employee'` y lleva el `userId` de la empresa, de modo
 * que el empleado opera sobre los datos de su empresa igual que antes.
 */
class AuthEmployeeService {
  async login(email, password, deviceInfo = {}) {
    const startedAt = Date.now();
    const domain = emailDomain(normalizeEmail(email));
    logEvent('info', 'auth.login.started', {
      actor: { type: 'employee' },
      emailDomain: domain,
      ip: deviceInfo.ip ?? null,
      country: deviceInfo.country ?? null,
      requestPath: '/foundation/auth/employees/login',
    });
    const attempt = await accessSecurity.assertAllowed(attemptContext(deviceInfo, {
      email,
      requestPath: '/foundation/auth/employees/login',
      eventType: 'login',
    }));

    try {
      const normalized = String(email ?? '').trim().toLowerCase();
      const employee = await employeesService.findByEmailWithPassword(normalized);
      if (!employee) {
        logEvent('warn', 'auth.login.failed', {
          actor: { type: 'employee' }, reason: 'user_not_found', emailDomain: domain,
          durationMs: Date.now() - startedAt,
        });
        metricsRegistry.counter('auth_login_total', { type: 'employee', outcome: 'rejected', reason: 'user_not_found' });
        throw HttpError.unauthorized('Invalid credentials');
      }
      if (employee.security?.lockedUntil && new Date(employee.security.lockedUntil) > new Date()) {
        logEvent('warn', 'auth.login.failed', {
          actor: { type: 'employee', id: employee.id, companyId: employee.userId, employeeId: employee.id },
          employeeId: employee.id,
          reason: 'locked',
          lockedUntil: employee.security.lockedUntil,
          durationMs: Date.now() - startedAt,
        });
        metricsRegistry.counter('auth_login_total', { type: 'employee', outcome: 'rejected', reason: 'locked' });
        throw HttpError.unauthorized('Invalid credentials');
      }

      const valid = await comparePassword(password, employee.passwordHash);
      if (!valid) {
        const updated = await employeesService.incrementLoginAttempts(employee.id);
        const attempts = updated?.security?.loginAttempts ?? 0;
        if (attempts >= MAX_LOGIN_ATTEMPTS) {
          const lockedAt = new Date();
          const lockedUntil = new Date(lockedAt.getTime() + LOCK_DURATION_MS);
          await employeesService.updateLoginSecurity(employee.id, {
            'security.loginAttempts': 0,
            'security.lastLockedAt': lockedAt,
            'security.lockedUntil': lockedUntil,
          });
          logEvent('warn', 'auth.login.locked', {
            actor: { type: 'employee', id: employee.id, companyId: employee.userId, employeeId: employee.id },
            employeeId: employee.id,
            attempts,
            maxAttempts: MAX_LOGIN_ATTEMPTS,
            lockedUntil,
          });
          logEvent('warn', 'auth.login.failed', {
            actor: { type: 'employee', id: employee.id, companyId: employee.userId, employeeId: employee.id },
            employeeId: employee.id, reason: 'bad_credentials', attempts, maxAttempts: MAX_LOGIN_ATTEMPTS,
            durationMs: Date.now() - startedAt,
          });
          metricsRegistry.counter('auth_lockouts_total', { type: 'employee' });
          metricsRegistry.counter('auth_login_total', { type: 'employee', outcome: 'rejected', reason: 'bad_credentials' });
          throw HttpError.unauthorized('Invalid credentials');
        }
        await employeesService.updateLoginSecurity(employee.id, { 'security.loginAttempts': attempts });
        logEvent('warn', 'auth.login.failed', {
          actor: { type: 'employee', id: employee.id, companyId: employee.userId, employeeId: employee.id },
          employeeId: employee.id, reason: 'bad_credentials', attempts, maxAttempts: MAX_LOGIN_ATTEMPTS,
          durationMs: Date.now() - startedAt,
        });
        metricsRegistry.counter('auth_login_total', { type: 'employee', outcome: 'rejected', reason: 'bad_credentials' });
        throw HttpError.unauthorized('Invalid credentials');
      }

      if (employee.recordStatus !== 'active' || employee.status !== EMPLOYEE_STATUS.ACTIVE) {
        logEvent('warn', 'auth.login.failed', {
          actor: { type: 'employee', id: employee.id, companyId: employee.userId, employeeId: employee.id },
          employeeId: employee.id, reason: 'inactive', durationMs: Date.now() - startedAt,
        });
        metricsRegistry.counter('auth_login_total', { type: 'employee', outcome: 'rejected', reason: 'inactive' });
        throw HttpError.forbidden('Employee account inactive');
      }
      await assertNotSecurityBlocked(employee.email, deviceInfo.ip);

      await employeesService.updateLoginSecurity(employee.id, {
        'security.loginAttempts': 0,
        'security.lockedUntil': null,
        'security.lastLoginAt': new Date(),
      });

      const { accessToken, refreshToken } = await this.#createTokens(employee, deviceInfo);
      await accessSecurity.recordAllowed(attempt, employee.id);
      logEvent('info', 'auth.login.succeeded', {
        actor: { type: 'employee', id: employee.id, companyId: employee.userId, employeeId: employee.id },
        employeeId: employee.id,
        userId: employee.userId,
        companyId: employee.userId,
        roles: EMPLOYEE_ROLE_TO_USER_ROLES[employee.role] ?? [],
        durationMs: Date.now() - startedAt,
      });
      metricsRegistry.counter('auth_login_total', { type: 'employee', outcome: 'success', reason: 'ok' });
      return {
        user: this.#publicEmployee(employee),
        company: await this.#company(employee.userId),
        accessToken,
        refreshToken,
      };
    } catch (error) {
      await accessSecurity.recordFailedLogin(attempt, error);
      throw error;
    }
  }

  async refresh(refreshTokenStr, deviceInfo = {}) {
    const startedAt = Date.now();
    try {
      let payload;
      try { payload = getJwtManager().verifyRefreshToken(refreshTokenStr); }
      catch { throw HttpError.unauthorized('Invalid refresh token'); }
      if (payload.type !== 'employee') throw HttpError.unauthorized('Invalid refresh token');

      const oldId = Number(payload.jti);
      const existing = await tokensService.validateSession(oldId);
      if (!existing || Number(existing.userId) !== Number(payload.id)) {
        throw HttpError.unauthorized('Session expired or revoked');
      }

      const employee = await employeesService.findByIdWithPassword(payload.id);
      if (!employee || employee.recordStatus !== 'active' || employee.status !== EMPLOYEE_STATUS.ACTIVE) {
        throw HttpError.forbidden('Employee account inactive');
      }
      await assertNotSecurityBlocked(employee.email, deviceInfo.ip);

      const audience = deviceInfo.audience ?? 'web';
      const result = await tokensService.rotateSession(oldId, payload.id, audience, deviceInfo);
      if (!result) throw HttpError.unauthorized('Session expired or revoked');

      const newJti = String(result.newSession.id);
      const accessToken = this.#signAccess(employee, newJti);
      const newRefreshToken = getJwtManager().signRefreshToken({ id: employee.id, type: 'employee' }, newJti);
      logEvent('info', 'auth.refresh.succeeded', {
        actor: { type: 'employee', id: employee.id, companyId: employee.userId, employeeId: employee.id },
        employeeId: employee.id,
        userId: employee.userId,
        companyId: employee.userId,
        audience,
        durationMs: Date.now() - startedAt,
      });
      metricsRegistry.counter('auth_refresh_total', { type: 'employee', outcome: 'success', reason: 'ok' });
      return { accessToken, refreshToken: newRefreshToken };
    } catch (error) {
      const reason = error?.code ?? error?.message ?? 'refresh_failed';
      logEvent('warn', 'auth.refresh.failed', {
        actor: { type: 'employee' },
        reason,
        errorCode: error?.code ?? null,
        durationMs: Date.now() - startedAt,
      });
      metricsRegistry.counter('auth_refresh_total', { type: 'employee', outcome: 'rejected', reason });
      throw error;
    }
  }

  async forgotPassword(email, deviceInfo = {}) {
    const startedAt = Date.now();
    const domain = emailDomain(normalizeEmail(email));
    const attempt = await passwordResetSecurity.assertAllowed(attemptContext(deviceInfo, {
      email,
      requestPath: deviceInfo.requestPath ?? '/foundation/auth/employees/forgot-password',
      eventType: 'password_reset',
    }));

    try {
      const normalizedEmail = normalizeEmail(email);
      const employee = await employeesService.findByEmailWithPassword(normalizedEmail);
      if (!employee) {
        await accessSecurity.recordAllowed(attempt, null);
        logEvent('info', 'auth.password_reset.requested', {
          actor: { type: 'employee' }, found: false, emailSent: false, emailDomain: domain,
          durationMs: Date.now() - startedAt,
        });
        metricsRegistry.counter('auth_password_reset_total', { outcome: 'requested', reason: 'not_found' });
        return { message: 'If the email exists, a reset link has been sent' };
      }

      const resetToken = crypto.randomBytes(32).toString('hex');
      const expires = new Date(Date.now() + RESET_TOKEN_TTL_MS);
      await employeesService.updateLoginSecurity(employee.id, {
        'security.passwordResetToken': sha256(resetToken),
        'security.passwordResetExpires': expires,
      });

      let emailSent = false;
      try {
        emailSent = await sendPasswordResetEmail({
          email: employee.email,
          fullName: employee.name,
          token: resetToken,
          audience: 'employee',
          expiresAt: expires,
        });
        logEvent('info', 'auth.password_reset.requested', {
          actor: { type: 'employee', id: employee.id, companyId: employee.userId, employeeId: employee.id },
          employeeId: employee.id, found: true, emailSent, emailDomain: domain,
          durationMs: Date.now() - startedAt,
        });
        metricsRegistry.counter('auth_password_reset_total', { outcome: 'requested', reason: emailSent ? 'sent' : 'email_failed' });
      } catch (error) {
        logEvent('warn', 'auth.password_reset.email_failed', {
          employeeId: employee.id,
          found: true,
          emailSent: false,
          errorCode: error?.code ?? 'EMAIL_SEND_FAILED',
          error: error?.message,
        });
      }

      await accessSecurity.recordAllowed(attempt, employee.id);
      return { message: 'If the email exists, a reset link has been sent' };
    } catch (error) {
      await accessSecurity.recordFailedPasswordReset(attempt, error);
      throw error;
    }
  }

  async resetPassword(token, newPassword, deviceInfo = {}) {
    const startedAt = Date.now();
    if (!token || !newPassword) throw HttpError.badRequest('Token and new password are required');
    const attempt = await passwordResetSecurity.assertAllowed(attemptContext(deviceInfo, {
      requestPath: deviceInfo.requestPath ?? '/foundation/auth/employees/reset-password',
      eventType: 'password_reset',
    }));
    try {
      const passwordError = validatePassword(newPassword);
      if (passwordError) throw HttpError.badRequest(passwordError);

      const employee = await employeesService.findByResetToken(sha256(token));
      if (!employee) throw HttpError.badRequest('Invalid or expired reset token');

      attempt.email = normalizeEmail(employee.email);
      attempt.emailDomain = emailDomain(attempt.email);

      const personalPasswordError = validatePassword(newPassword, {
        email: employee.email,
        fullName: employee.name,
      });
      if (personalPasswordError) throw HttpError.badRequest(personalPasswordError);

      const expires = employee.security?.passwordResetExpires;
      if (!expires || new Date(expires) < new Date()) throw HttpError.badRequest('Invalid or expired reset token');

      await employeesService.changePassword(employee.id, newPassword);
      await employeesService.updateLoginSecurity(employee.id, {
        'security.passwordResetToken': null,
        'security.passwordResetExpires': null,
        'security.loginAttempts': 0,
        'security.lockedUntil': null,
      });
      await tokensService.revokeAllSessions(employee.id);
      await accessSecurity.recordAllowed(attempt, employee.id);
      logEvent('info', 'auth.password_reset.completed', {
        actor: { type: 'employee', id: employee.id, companyId: employee.userId, employeeId: employee.id },
        employeeId: employee.id,
        durationMs: Date.now() - startedAt,
      });
      metricsRegistry.counter('auth_password_reset_total', { outcome: 'success', reason: 'ok' });
      return { message: 'Password reset successful' };
    } catch (error) {
      await accessSecurity.recordFailedPasswordReset(attempt, error);
      const reason = error?.code ?? error?.message ?? 'reset_failed';
      logEvent('warn', 'auth.password_reset.failed', {
        actor: { type: 'employee' }, reason, errorCode: error?.code ?? null,
        durationMs: Date.now() - startedAt,
      });
      metricsRegistry.counter('auth_password_reset_total', { outcome: 'failed', reason });
      throw error;
    }
  }

  async #createTokens(employee, deviceInfo) {
    const audience = deviceInfo.audience ?? 'web';
    const session = await tokensService.createSession(employee.id, audience, deviceInfo);
    const jti = String(session.id);
    const accessToken = this.#signAccess(employee, jti);
    const refreshToken = getJwtManager().signRefreshToken({ id: employee.id, type: 'employee' }, jti);
    return { accessToken, refreshToken };
  }

  #signAccess(employee, jti) {
    const roles = EMPLOYEE_ROLE_TO_USER_ROLES[employee.role] ?? [];
    return getJwtManager().signAccessToken({
      id: employee.id,
      type: 'employee',
      email: employee.email,
      fullName: employee.name,
      roles,
      userId: employee.userId,
      employeeId: employee.id,
    }, jti);
  }

  #publicEmployee(employee) {
    return {
      id: employee.id,
      fullName: employee.name,
      email: employee.email,
      roles: EMPLOYEE_ROLE_TO_USER_ROLES[employee.role] ?? [],
      userId: employee.userId,
      employeeId: employee.id,
      role: employee.role,
    };
  }

  async #company(userId) {
    const owner = await usersService.findById(userId);
    return {
      id: userId,
      name: owner?.companyName || owner?.fullName || '',
      businessType: owner?.businessType ?? 'retail',
      logoUrl: owner?.companyLogoUrl ?? '',
      whatsapp: owner?.companyWhatsapp ?? '',
      phone: owner?.phone ?? '',
      documentType: owner?.documentType ?? '',
      documentNumber: owner?.documentNumber ?? '',
      nitVerificationDigit: owner?.nitVerificationDigit ?? '',
      fiscalAddress: owner?.fiscalAddress ?? '',
      fiscalCity: owner?.fiscalCity ?? '',
      fiscalDepartment: owner?.fiscalDepartment ?? '',
      taxRegime: owner?.taxRegime ?? '',
      invoiceResolutionNumber: owner?.invoiceResolutionNumber ?? '',
      invoiceResolutionDate: owner?.invoiceResolutionDate ?? '',
      invoicePrefix: owner?.invoicePrefix ?? '',
      invoiceRangeFrom: owner?.invoiceRangeFrom ?? '',
      invoiceRangeTo: owner?.invoiceRangeTo ?? '',
      invoiceResolutionValidFrom: owner?.invoiceResolutionValidFrom ?? '',
      invoiceResolutionValidUntil: owner?.invoiceResolutionValidUntil ?? '',
    };
  }
}

/** Bloqueo de correo/dominio o IP aplicado también al login de empleados. */
async function assertNotSecurityBlocked(email, ip) {
  const [emailBlock, ipBlock] = await Promise.all([
    blockedEmailService.findBlocking(email),
    ip ? blockedIpService.findBlocking(ip) : Promise.resolve(null),
  ]);
  if (emailBlock) {
    throw new HttpError(403, 'Account blocked by security policy', {
      code: 'ACCOUNT_BLOCKED',
    });
  }
  if (ipBlock) {
    throw new HttpError(403, 'Access blocked by security policy', {
      code: 'ACCESS_BLOCKED',
    });
  }
}

module.exports = { AuthEmployeeService, authEmployeeService: new AuthEmployeeService() };
