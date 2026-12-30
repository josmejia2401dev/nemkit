'use strict';

const crypto = require('crypto');
const { HttpError, hashPassword, comparePassword, sha256, validatePassword } = require('../internal');
const { ACCOUNT_TYPE } = require('../foundation.constants');
const { getEnv, getLogger, getJwtManager, isEmailVerificationEnabled } = require('../context');
const { usersService } = require('../users/users.service');
const { tokensService } = require('../tokens/tokens.service');
const {
  assertNotifier,
  createOtp,
  getOtpConfig,
  hashCode,
  safeEqual,
  sendVerificationEmail,
} = require('../auth-otp/otp.service');
const { sendPasswordResetEmail } = require('../auth-reset/password-reset.email');
const { registrationSecurity } = require('../security/guards/registration-security.service');
const { passwordResetSecurity } = require('../security/guards/password-reset-security');
const { normalizeEmail, emailDomain } = require('../security/shared/security.utils');
const { blockedEmailService } = require('../security/blocked-emails/blocked-emails.service');
const { blockedIpService } = require('../security/blocked-ips/blocked-ips.service');
const { legalService } = require('../legal/legal.service');

const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

class AuthService {

  async register(payload, deviceInfo = {}) {
    // Barreras transversales: IP, rate limit, país, listas negras y Turnstile.
    // Se ejecutan antes de crear la cuenta; todo rechazo queda auditado.
    const attempt = await registrationSecurity.assertAllowed({
      email: payload.email,
      ip: deviceInfo.ip,
      userAgent: deviceInfo.userAgent,
      turnstileToken: payload.turnstileToken,
      country: payload.country,
      countrySource: payload.countrySource,
      region: payload.region,
      locale: payload.locale,
      timezone: payload.timezone,
      requestPath: '/foundation/auth/users/register',
      eventType: 'registration',
    });

    try {
      // La aceptación de Términos y Política de Datos es obligatoria; se valida
      // antes de crear la cuenta y se guarda como evidencia versionada.
      const legalAcceptance = legalService.assertRegistrationConsent(payload);
      const userPayload = {
        ...payload,
        consents: legalAcceptance.consents,
        marketingConsent: legalAcceptance.marketingConsent,
        marketingConsentUpdatedAt: legalAcceptance.marketingConsentUpdatedAt,
      };

      if (!isEmailVerificationEnabled()) {
        const user = await usersService.create(userPayload);
        await this.#recordLegalAcceptance(user, legalAcceptance, deviceInfo);
        const { accessToken, refreshToken } = await this.#createTokens(user, deviceInfo);
        await registrationSecurity.recordAllowed(attempt, user.id);
        return {
          user: this.#publicUser(user),
          company: await this.#company(user),
          accessToken,
          refreshToken,
        };
      }

      // Fallar antes de crear la cuenta si el proyecto no tiene transporte de correo.
      assertNotifier();

      const user = await usersService.create(userPayload);
      await this.#recordLegalAcceptance(user, legalAcceptance, deviceInfo);
      const otp = createOtp();
      await usersService.setEmailVerification(user.id, {
        'emailVerification.codeHash': otp.codeHash,
        'emailVerification.expiresAt': otp.expiresAt,
        'emailVerification.attempts': 0,
        'emailVerification.lastSentAt': new Date(),
      });

      let verificationEmailSent = true;
      try {
        await sendVerificationEmail({
          email: user.email,
          fullName: user.fullName,
          code: otp.code,
          expiresAt: otp.expiresAt,
        });
      } catch (error) {
        verificationEmailSent = false;
        getLogger().warn('Verification email could not be sent', {
          userId: user.id,
          code: error?.code,
          error: error?.message,
        });
      }

      await registrationSecurity.recordAllowed(attempt, user.id);
      return {
        user: this.#publicUser(user),
        company: await this.#company(user),
        requiresVerification: true,
        verificationEmailSent,
      };
    } catch (error) {
      await registrationSecurity.recordFailedCreation(attempt, error);
      throw error;
    }
  }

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
      requestPath: '/foundation/auth/users/login',
      eventType: 'login',
    });

    try {
      const user = await usersService.findByEmail(email);
      if (!user) {
        getLogger().warn('Login failed', { found: false });
        throw HttpError.unauthorized('Invalid credentials');
      }
      if (user.recordStatus !== 'active') throw HttpError.forbidden('User inactive');
      await assertNotSecurityBlocked(user.email, deviceInfo.ip);

      if (user.security?.lockedUntil && new Date(user.security.lockedUntil) > new Date()) {
        getLogger().warn('Login rejected for temporarily locked account', {
          userId: user.id,
        });
        throw HttpError.unauthorized('Invalid credentials');
      }

      const valid = await comparePassword(password, user.passwordHash);
      if (!valid) {
        const attempts = (user.security?.loginAttempts ?? 0) + 1;
        if (attempts >= MAX_LOGIN_ATTEMPTS) {
          const lockedAt = new Date();
          const lockedUntil = new Date(lockedAt.getTime() + LOCK_DURATION_MS);
          await usersService.updateLoginSecurity(user.id, {
            'security.loginAttempts': 0,
            'security.lastLockedAt': lockedAt,
            'security.lockedUntil': lockedUntil,
          });
          getLogger().warn('Login account locked after repeated failures', {
            userId: user.id,
            maxAttempts: MAX_LOGIN_ATTEMPTS,
            lockedUntil,
          });
          throw HttpError.unauthorized('Invalid credentials');
        }
        await usersService.updateLoginSecurity(user.id, { 'security.loginAttempts': attempts });
        getLogger().warn('Login failed', {
          userId: user.id,
          attempts,
          maxAttempts: MAX_LOGIN_ATTEMPTS,
        });
        throw HttpError.unauthorized('Invalid credentials');
      }

      if (isEmailVerificationEnabled() && user.emailVerified !== true) {
        throw new HttpError(403, 'Email is not verified', {
          code: 'EMAIL_NOT_VERIFIED',
        });
      }

      await usersService.updateLoginSecurity(user.id, { 'security.loginAttempts': 0, 'security.lockedUntil': null, 'security.lastLoginAt': new Date() });
      const { accessToken, refreshToken } = await this.#createTokens(user, deviceInfo);
      await registrationSecurity.recordAllowed(attempt, user.id);
      return {
        user: this.#publicUser(user),
        company: await this.#company(user),
        accessToken,
        refreshToken,
        mustChangePassword: user.security?.mustChangePassword ?? false,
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
    const session = await tokensService.validateSession(oldId);
    if (!session) throw HttpError.unauthorized('Session expired or revoked');

    const user = await usersService.getById(payload.id);
    if (user.recordStatus !== 'active') throw HttpError.forbidden('User inactive');
    await assertNotSecurityBlocked(user.email, deviceInfo.ip);
    if (isEmailVerificationEnabled() && user.emailVerified !== true) {
      throw new HttpError(403, 'Email is not verified', {
        code: 'EMAIL_NOT_VERIFIED',
      });
    }

    const audience = deviceInfo.audience ?? 'web';
    const result = await tokensService.rotateSession(oldId, payload.id, audience, deviceInfo);
    if (!result) throw HttpError.unauthorized('Session expired or revoked');

    const newJti = String(result.newSession.id);
    const userId = this.#companyUserId(user);
    const businessType = await this.#resolveBusinessType(user, userId);
    const accessToken = getJwtManager().signAccessToken({ id: user.id, email: user.email, fullName: user.fullName, roles: user.roles, userId, employeeId: user.employeeId ?? null, businessType }, newJti);
    const newRefreshToken = getJwtManager().signRefreshToken({ id: user.id }, newJti);

    return { accessToken, refreshToken: newRefreshToken };
  }

  async logout(userId, jti, audience = 'web') {
    await tokensService.revokeByAudience(userId, audience);
    tokensService.blacklistJti(jti, 30 * 60 * 1000);
    return { message: 'Logged out' };
  }

  /**
   * Solicita reset de contraseña. Genera un token y lo guarda con expiración.
   * Responde de forma neutra (no revela si el email existe).
   * En un entorno real, el token se enviaría por email; aquí se retorna para MVP/dev.
   */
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
      requestPath: deviceInfo.requestPath ?? '/foundation/auth/users/forgot-password',
      eventType: 'password_reset',
    });

    try {
      const normalizedEmail = normalizeEmail(email);
      const user = await usersService.findByEmail(normalizedEmail);
      // Respuesta neutra siempre — no filtrar existencia de cuentas.
      if (!user) {
        await registrationSecurity.recordAllowed(attempt, null);
        getLogger().info('Password reset requested', { found: false, emailSent: false });
        return { message: 'If the email exists, a reset link has been sent' };
      }

      const resetToken = crypto.randomBytes(32).toString('hex');
      const expires = new Date(Date.now() + RESET_TOKEN_TTL_MS);
      await usersService.updateLoginSecurity(user.id, {
        'security.passwordResetToken': sha256(resetToken),
        'security.passwordResetExpires': expires,
      });

      // El correo no debe romper el contrato neutro: si falla, se registra y la
      // respuesta sigue siendo la misma para no revelar la cuenta.
      let emailSent = false;
      try {
        emailSent = await sendPasswordResetEmail({
          email: user.email,
          fullName: user.fullName,
          token: resetToken,
          audience: 'web',
          expiresAt: expires,
        });
        getLogger().info('Password reset requested', {
          userId: user.id,
          found: true,
          emailSent,
        });
      } catch (error) {
        getLogger().warn('Could not send password reset email', {
          userId: user.id,
          found: true,
          emailSent: false,
          code: error?.code ?? 'EMAIL_SEND_FAILED',
          error: error?.message,
        });
      }

      // Solo en desarrollo se retorna el token en claro para pruebas locales.
      const response = { message: 'If the email exists, a reset link has been sent' };
      if (getEnv().NODE_ENV === 'development') response.resetToken = resetToken;
      await registrationSecurity.recordAllowed(attempt, user.id);
      return response;
    } catch (error) {
      await registrationSecurity.recordFailedPasswordReset(attempt, error);
      throw error;
    }
  }

  /**
   * Restablece la contraseña usando el token de reset.
   */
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
      requestPath: deviceInfo.requestPath ?? '/foundation/auth/users/reset-password',
      eventType: 'password_reset',
    });
    try {
      const passwordError = validatePassword(newPassword);
      if (passwordError) throw HttpError.badRequest(passwordError);

      const user = await usersService.findByResetToken(sha256(token));
      if (!user) throw HttpError.badRequest('Invalid or expired reset token');

      attempt.email = normalizeEmail(user.email);
      attempt.emailDomain = emailDomain(attempt.email);

      const personalPasswordError = validatePassword(newPassword, {
        email: user.email,
        fullName: user.fullName,
      });
      if (personalPasswordError) throw HttpError.badRequest(personalPasswordError);

      const expires = user.security?.passwordResetExpires;
      if (!expires || new Date(expires) < new Date()) throw HttpError.badRequest('Invalid or expired reset token');

      await usersService.changePassword(user.id, newPassword);
      await usersService.updateLoginSecurity(user.id, {
        'security.passwordResetToken': null,
        'security.passwordResetExpires': null,
        'security.loginAttempts': 0,
        'security.lockedUntil': null,
      });

      // Revocar todas las sesiones activas por seguridad
      await tokensService.revokeAllSessions(user.id);
      await registrationSecurity.recordAllowed(attempt, user.id);

      return { message: 'Password reset successful' };
    } catch (error) {
      await registrationSecurity.recordFailedPasswordReset(attempt, error);
      throw error;
    }
  }

  /**
   * Valida el OTP de activación. Devuelve tokens para dejar la sesión iniciada.
   */
  async verifyEmail(email, code, deviceInfo = {}) {
    if (!isEmailVerificationEnabled()) {
      throw new HttpError(400, 'Email verification is disabled', {
        code: 'EMAIL_VERIFICATION_DISABLED',
      });
    }

    const user = await usersService.findByEmailWithVerification(email);
    if (!user) {
      throw new HttpError(400, 'Invalid verification code', { code: 'OTP_INVALID' });
    }
    await assertNotSecurityBlocked(user.email, deviceInfo.ip);
    if (user.emailVerified === true) {
      throw new HttpError(409, 'Email already verified', { code: 'EMAIL_ALREADY_VERIFIED' });
    }

    const verification = user.emailVerification ?? {};
    if (!verification.codeHash || !verification.expiresAt) {
      throw new HttpError(400, 'Invalid verification code', { code: 'OTP_INVALID' });
    }
    if (new Date(verification.expiresAt).getTime() < Date.now()) {
      throw new HttpError(400, 'Verification code expired', { code: 'OTP_EXPIRED' });
    }

    const config = getOtpConfig();
    if ((verification.attempts ?? 0) >= config.maxAttempts) {
      throw new HttpError(429, 'Too many verification attempts', { code: 'OTP_ATTEMPTS_EXCEEDED' });
    }

    const expected = hashCode(String(code));
    if (!safeEqual(expected, verification.codeHash)) {
      await usersService.incrementVerificationAttempts(user.id);
      throw new HttpError(400, 'Invalid verification code', { code: 'OTP_INVALID' });
    }

    await usersService.markEmailVerified(user.id);
    const { accessToken, refreshToken } = await this.#createTokens(
      { ...user, emailVerified: true },
      deviceInfo,
    );

    return {
      user: this.#publicUser(user),
      company: await this.#company(user),
      accessToken,
      refreshToken,
    };
  }

  /**
   * Reenvía el OTP con respuesta neutra para no revelar si el correo existe.
   */
  async resendVerification(email) {
    if (!isEmailVerificationEnabled()) {
      throw new HttpError(400, 'Email verification is disabled', {
        code: 'EMAIL_VERIFICATION_DISABLED',
      });
    }
    assertNotifier();

    const neutral = { message: 'If the account needs verification, a code was sent' };
    const user = await usersService.findByEmailWithVerification(email);
    if (!user || user.emailVerified === true) return neutral;

    const config = getOtpConfig();
    const lastSentAt = user.emailVerification?.lastSentAt;
    if (lastSentAt && Date.now() - new Date(lastSentAt).getTime() < config.resendCooldownMs) {
      throw new HttpError(429, 'Please wait before requesting another code', {
        code: 'OTP_RESEND_TOO_SOON',
      });
    }

    const otp = createOtp();
    await usersService.setEmailVerification(user.id, {
      'emailVerification.codeHash': otp.codeHash,
      'emailVerification.expiresAt': otp.expiresAt,
      'emailVerification.attempts': 0,
      'emailVerification.lastSentAt': new Date(),
    });
    await sendVerificationEmail({
      email: user.email,
      fullName: user.fullName,
      code: otp.code,
      expiresAt: otp.expiresAt,
    });

    return neutral;
  }

  async #createTokens(user, deviceInfo) {
    const audience = deviceInfo.audience ?? 'web';
    const session = await tokensService.createSession(user.id, audience, deviceInfo);
    const jti = String(session.id);
    const userId = this.#companyUserId(user);
    const businessType = await this.#resolveBusinessType(user, userId);
    const accessToken = getJwtManager().signAccessToken({ id: user.id, email: user.email, fullName: user.fullName, roles: user.roles, userId, employeeId: user.employeeId ?? null, businessType }, jti);
    const refreshToken = getJwtManager().signRefreshToken({ id: user.id }, jti);
    return { accessToken, refreshToken };
  }

  #publicUser(user) {
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      roles: user.roles,
      userId: this.#companyUserId(user),
    };
  }

  #companyUserId(user) {
    const isPlatformAccount = [ACCOUNT_TYPE.SUPERADMIN, ACCOUNT_TYPE.UNASSIGNED_EMPLOYEE].includes(user.accountType)
      || (user.roles?.includes('SUPERADMIN') && !user.roles?.includes('ADMIN') && !user.companyName);
    return isPlatformAccount ? null : user.userId ?? user.id;
  }

  /**
   * Tipo de negocio de la empresa (lo define el dueño). Para el dueño se lee directo;
   * para un empleado se resuelve desde el dueño de su cuenta. Solo en login/refresh.
   */
  async #resolveBusinessType(user, userId) {
    if (user.businessType && (user.userId == null || user.userId === user.id)) {
      return user.businessType;
    }
    if (userId == null) return 'retail';
    const owner = await usersService.findById(userId);
    return owner?.businessType ?? 'retail';
  }

  /**
   * Histórico inmutable de la aceptación. La copia resumida ya quedó en el
   * usuario, así que un fallo aquí no debe romper un registro completado.
   */
  async #recordLegalAcceptance(user, acceptance, deviceInfo) {
    try {
      await legalService.recordAcceptance({
        userId: user.id,
        termsVersion: acceptance.termsVersion,
        privacyVersion: acceptance.privacyVersion,
        acceptedAt: acceptance.consents.termsAndConditions.acceptedAt,
        marketingConsent: acceptance.marketingConsent,
        ip: deviceInfo.ip ?? null,
        userAgent: deviceInfo.userAgent ?? null,
        source: 'register',
      });
    } catch (error) {
      getLogger().warn('Legal acceptance could not be recorded', {
        userId: user.id,
        error: error?.message,
      });
    }
  }

  /**
   * Resuelve la empresa a la que pertenece el usuario para mostrarla
   * tras el login. Para el dueño es su propia cuenta; para un empleado, la del admin.
   */
  async #company(user) {
    const userId = this.#companyUserId(user);
    if (userId == null) {
      return {
        id: null, name: '', businessType: 'retail', logoUrl: '', whatsapp: '', phone: '',
        documentType: '', documentNumber: '', nitVerificationDigit: '',
        fiscalAddress: '', fiscalCity: '', fiscalDepartment: '', taxRegime: '',
        invoiceResolutionNumber: '', invoiceResolutionDate: '', invoicePrefix: '',
        invoiceRangeFrom: '', invoiceRangeTo: '',
        invoiceResolutionValidFrom: '', invoiceResolutionValidUntil: '',
      };
    }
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

/**
 * Un correo/dominio o una IP en las listas negras impide autenticarse. Se
 * consulta también en refresh para cortar sesiones emitidas antes del bloqueo.
 */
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

module.exports = { AuthService, authService: new AuthService() };
