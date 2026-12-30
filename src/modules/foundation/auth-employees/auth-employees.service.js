'use strict';

const crypto = require('crypto');
const { HttpError, comparePassword, sha256, validatePassword } = require('../internal');
const { getEnv, getLogger, getJwtManager } = require('../context');
const { employeesService } = require('../employees/employees.service');
const { usersService } = require('../users/users.service');
const { tokensService } = require('../tokens/tokens.service');
const { blockedEmailService } = require('../security/blocked-emails/blocked-emails.service');
const { sendPasswordResetEmail } = require('../auth-reset/password-reset.email');
const { blockedIpService } = require('../security/blocked-ips/blocked-ips.service');
const { registrationSecurity } = require('../security/guards/registration-security.service');
const { passwordResetSecurity } = require('../security/guards/password-reset-security');
const { normalizeEmail, emailDomain } = require('../security/shared/security.utils');
const { EMPLOYEE_ROLE_TO_USER_ROLES, EMPLOYEE_STATUS } = require('../foundation.constants');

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
    const attempt = await registrationSecurity.assertAllowed({
      email,
      ip: deviceInfo.ip,
      userAgent: deviceInfo.userAgent,
      turnstileToken: deviceInfo.turnstileToken,
      country: deviceInfo.country,
      countrySource: deviceInfo.countrySource,
      region: deviceInfo.region,
      locale: deviceInfo.locale,
      timezone: deviceInfo.timezone,
      requestPath: '/foundation/auth/employees/login',
      eventType: 'login',
    });

    try {
      const normalized = String(email ?? '').trim().toLowerCase();
      const employee = await employeesService.findByEmailWithPassword(normalized);
      if (!employee) {
        getLogger().warn('Employee login failed', { found: false });
        throw HttpError.unauthorized('Invalid credentials');
      }
      if (employee.recordStatus !== 'active' || employee.status !== EMPLOYEE_STATUS.ACTIVE) {
        throw HttpError.forbidden('Employee account inactive');
      }
      await assertNotSecurityBlocked(employee.email, deviceInfo.ip);

      if (employee.security?.lockedUntil && new Date(employee.security.lockedUntil) > new Date()) {
        getLogger().warn('Employee login rejected for temporarily locked account', {
          employeeId: employee.id,
        });
        throw HttpError.unauthorized('Invalid credentials');
      }

      const valid = await comparePassword(password, employee.passwordHash);
      if (!valid) {
        const attempts = (employee.security?.loginAttempts ?? 0) + 1;
        if (attempts >= MAX_LOGIN_ATTEMPTS) {
          const lockedAt = new Date();
          const lockedUntil = new Date(lockedAt.getTime() + LOCK_DURATION_MS);
          await employeesService.updateLoginSecurity(employee.id, {
            'security.loginAttempts': 0,
            'security.lastLockedAt': lockedAt,
            'security.lockedUntil': lockedUntil,
          });
          getLogger().warn('Employee login account locked after repeated failures', {
            employeeId: employee.id,
            maxAttempts: MAX_LOGIN_ATTEMPTS,
            lockedUntil,
          });
          throw HttpError.unauthorized('Invalid credentials');
        }
        await employeesService.updateLoginSecurity(employee.id, { 'security.loginAttempts': attempts });
        getLogger().warn('Employee login failed', {
          employeeId: employee.id,
          attempts,
          maxAttempts: MAX_LOGIN_ATTEMPTS,
        });
        throw HttpError.unauthorized('Invalid credentials');
      }

      await employeesService.updateLoginSecurity(employee.id, {
        'security.loginAttempts': 0,
        'security.lockedUntil': null,
        'security.lastLoginAt': new Date(),
      });

      const { accessToken, refreshToken } = await this.#createTokens(employee, deviceInfo);
      await registrationSecurity.recordAllowed(attempt, employee.id);
      return {
        user: this.#publicEmployee(employee),
        company: await this.#company(employee.userId),
        accessToken,
        refreshToken,
      };
    } catch (error) {
      await registrationSecurity.recordFailedLogin(attempt, error);
      throw error;
    }
  }

  async refresh(refreshTokenStr, deviceInfo = {}) {
    let payload;
    try { payload = getJwtManager().verifyRefreshToken(refreshTokenStr); }
    catch { throw HttpError.unauthorized('Invalid refresh token'); }

    const oldId = Number(payload.jti);
    const existing = await tokensService.validateSession(oldId);
    if (!existing) throw HttpError.unauthorized('Session expired or revoked');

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
    return { accessToken, refreshToken: newRefreshToken };
  }

  async forgotPassword(email, deviceInfo = {}) {
    const attempt = await passwordResetSecurity.assertAllowed({
      email,
      ip: deviceInfo.ip ?? null,
      userAgent: deviceInfo.userAgent ?? null,
      turnstileToken: deviceInfo.turnstileToken,
      country: deviceInfo.country,
      countrySource: deviceInfo.countrySource,
      region: deviceInfo.region,
      locale: deviceInfo.locale,
      timezone: deviceInfo.timezone,
      requestPath: deviceInfo.requestPath ?? '/foundation/auth/employees/forgot-password',
      eventType: 'password_reset',
    });

    try {
      const normalizedEmail = normalizeEmail(email);
      const employee = await employeesService.findByEmailWithPassword(normalizedEmail);
      if (!employee) {
        await registrationSecurity.recordAllowed(attempt, null);
        getLogger().info('Employee password reset requested', { found: false, emailSent: false });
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
        getLogger().info('Employee password reset requested', {
          employeeId: employee.id,
          found: true,
          emailSent,
        });
      } catch (error) {
        getLogger().warn('Could not send employee password reset email', {
          employeeId: employee.id,
          found: true,
          emailSent: false,
          code: error?.code ?? 'EMAIL_SEND_FAILED',
          error: error?.message,
        });
      }

      const response = { message: 'If the email exists, a reset link has been sent' };
      if (getEnv().NODE_ENV === 'development') response.resetToken = resetToken;
      await registrationSecurity.recordAllowed(attempt, employee.id);
      return response;
    } catch (error) {
      await registrationSecurity.recordFailedPasswordReset(attempt, error);
      throw error;
    }
  }

  async resetPassword(token, newPassword, deviceInfo = {}) {
    if (!token || !newPassword) throw HttpError.badRequest('Token and new password are required');
    const attempt = await passwordResetSecurity.assertAllowed({
      email: null,
      ip: deviceInfo.ip ?? null,
      userAgent: deviceInfo.userAgent ?? null,
      turnstileToken: deviceInfo.turnstileToken,
      country: deviceInfo.country,
      countrySource: deviceInfo.countrySource,
      region: deviceInfo.region,
      locale: deviceInfo.locale,
      timezone: deviceInfo.timezone,
      requestPath: deviceInfo.requestPath ?? '/foundation/auth/employees/reset-password',
      eventType: 'password_reset',
    });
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
      await registrationSecurity.recordAllowed(attempt, employee.id);
      return { message: 'Password reset successful' };
    } catch (error) {
      await registrationSecurity.recordFailedPasswordReset(attempt, error);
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
