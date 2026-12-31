'use strict';

const crypto = require('crypto');
const { HttpError, hashPassword, comparePassword, sha256, validatePassword, metricsRegistry } = require('../internal');
const { ACCOUNT_TYPE } = require('../foundation.constants');
const { getJwtManager, isEmailVerificationEnabled } = require('../context');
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
const { registrationSecurity: accessSecurity } = require('../security/guards/registration-security.service');
const { passwordResetSecurity } = require('../security/guards/password-reset-security');
const { attemptContext } = require('../auth-context');
const { normalizeEmail, emailDomain } = require('../security/shared/security.utils');
const { blockedEmailService } = require('../security/blocked-emails/blocked-emails.service');
const { blockedIpService } = require('../security/blocked-ips/blocked-ips.service');
const { legalService } = require('../legal/legal.service');
const { logEvent } = require('../event-log');

const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

class AuthService {

  async register(payload, deviceInfo = {}) {
    const startedAt = Date.now();
    const email = normalizeEmail(payload?.email);
    const domain = emailDomain(email);
    logEvent('info', 'auth.register.started', {
      actor: { type: 'anonymous' },
      emailDomain: domain,
      country: payload?.country ?? null,
      countrySource: payload?.countrySource ?? null,
      locale: payload?.locale ?? null,
      ip: deviceInfo.ip ?? null,
      requestPath: '/foundation/auth/users/register',
    });
    // Barreras transversales: IP, rate limit, país, listas negras y Turnstile.
    // Se ejecutan antes de crear la cuenta; todo rechazo queda auditado.
    const attempt = await accessSecurity.assertAllowed(attemptContext(deviceInfo, {
      email: payload.email,
      turnstileToken: payload.turnstileToken,
      telemetry: payload,
      requestPath: '/foundation/auth/users/register',
      eventType: 'registration',
    }));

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
        await accessSecurity.recordAllowed(attempt, user.id);
        logEvent('info', 'auth.register.succeeded', {
          actor: { type: 'company', id: user.id, companyId: user.id },
          userId: user.id,
          companyId: this.#companyUserId(user),
          requiresVerification: false,
          emailSent: false,
          durationMs: Date.now() - startedAt,
        });
        metricsRegistry.counter('auth_register_total', { type: 'company', outcome: 'success', reason: 'ok' });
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
        logEvent('warn', 'auth.email.verification_send.failed', {
          userId: user.id,
          errorCode: error?.code ?? null,
          error: error?.message,
        });
      }

      await accessSecurity.recordAllowed(attempt, user.id);
      logEvent('info', 'auth.register.succeeded', {
        actor: { type: 'company', id: user.id, companyId: user.id },
        userId: user.id,
        companyId: this.#companyUserId(user),
        requiresVerification: true,
        emailSent: verificationEmailSent,
        durationMs: Date.now() - startedAt,
      });
      metricsRegistry.counter('auth_register_total', { type: 'company', outcome: 'success', reason: 'verification_pending' });
      return {
        user: this.#publicUser(user),
        company: await this.#company(user),
        requiresVerification: true,
        verificationEmailSent,
      };
    } catch (error) {
      await accessSecurity.recordFailedCreation(attempt, error);
      const reason = error?.code ?? 'register_failed';
      logEvent('warn', 'auth.register.failed', {
        actor: { type: 'anonymous' },
        reason,
        errorCode: error?.code ?? null,
        emailDomain: domain,
        durationMs: Date.now() - startedAt,
      });
      metricsRegistry.counter('auth_register_total', { type: 'company', outcome: 'failed', reason });
      throw error;
    }
  }

  async login(email, password, deviceInfo = {}) {
    const startedAt = Date.now();
    const domain = emailDomain(normalizeEmail(email));
    logEvent('info', 'auth.login.started', {
      actor: { type: 'company' },
      emailDomain: domain,
      ip: deviceInfo.ip ?? null,
      country: deviceInfo.country ?? null,
      requestPath: '/foundation/auth/users/login',
    });
    const attempt = await accessSecurity.assertAllowed(attemptContext(deviceInfo, {
      email,
      requestPath: '/foundation/auth/users/login',
      eventType: 'login',
    }));

    try {
      const user = await usersService.findByEmail(email);
      if (!user) {
        logEvent('warn', 'auth.login.failed', {
          actor: { type: 'company' },
          reason: 'user_not_found',
          emailDomain: domain,
          durationMs: Date.now() - startedAt,
        });
        metricsRegistry.counter('auth_login_total', { type: 'company', outcome: 'rejected', reason: 'user_not_found' });
        throw HttpError.unauthorized('Invalid credentials');
      }
      if (user.security?.lockedUntil && new Date(user.security.lockedUntil) > new Date()) {
        logEvent('warn', 'auth.login.failed', {
          actor: { type: 'company', id: user.id, companyId: this.#companyUserId(user) },
          userId: user.id,
          reason: 'locked',
          lockedUntil: user.security.lockedUntil,
          durationMs: Date.now() - startedAt,
        });
        metricsRegistry.counter('auth_login_total', { type: 'company', outcome: 'rejected', reason: 'locked' });
        throw HttpError.unauthorized('Invalid credentials');
      }

      const valid = await comparePassword(password, user.passwordHash);
      if (!valid) {
        const updated = await usersService.incrementLoginAttempts(user.id);
        const attempts = updated?.security?.loginAttempts ?? 0;
        if (attempts >= MAX_LOGIN_ATTEMPTS) {
          const lockedAt = new Date();
          const lockedUntil = new Date(lockedAt.getTime() + LOCK_DURATION_MS);
          await usersService.updateLoginSecurity(user.id, {
            'security.loginAttempts': 0,
            'security.lastLockedAt': lockedAt,
            'security.lockedUntil': lockedUntil,
          });
          logEvent('warn', 'auth.login.locked', {
            actor: { type: 'company', id: user.id, companyId: this.#companyUserId(user) },
            userId: user.id,
            attempts,
            maxAttempts: MAX_LOGIN_ATTEMPTS,
            lockedUntil,
          });
          logEvent('warn', 'auth.login.failed', {
            actor: { type: 'company', id: user.id, companyId: this.#companyUserId(user) },
            userId: user.id,
            reason: 'bad_credentials',
            attempts,
            maxAttempts: MAX_LOGIN_ATTEMPTS,
            durationMs: Date.now() - startedAt,
          });
          metricsRegistry.counter('auth_lockouts_total', { type: 'company' });
          metricsRegistry.counter('auth_login_total', { type: 'company', outcome: 'rejected', reason: 'bad_credentials' });
          throw HttpError.unauthorized('Invalid credentials');
        }
        await usersService.updateLoginSecurity(user.id, { 'security.loginAttempts': attempts });
        logEvent('warn', 'auth.login.failed', {
          actor: { type: 'company', id: user.id, companyId: this.#companyUserId(user) },
          userId: user.id,
          reason: 'bad_credentials',
          attempts,
          maxAttempts: MAX_LOGIN_ATTEMPTS,
          durationMs: Date.now() - startedAt,
        });
        metricsRegistry.counter('auth_login_total', { type: 'company', outcome: 'rejected', reason: 'bad_credentials' });
        throw HttpError.unauthorized('Invalid credentials');
      }

      if (user.recordStatus !== 'active') {
        logEvent('warn', 'auth.login.failed', {
          actor: { type: 'company', id: user.id, companyId: this.#companyUserId(user) },
          userId: user.id, reason: 'inactive', durationMs: Date.now() - startedAt,
        });
        metricsRegistry.counter('auth_login_total', { type: 'company', outcome: 'rejected', reason: 'inactive' });
        throw HttpError.forbidden('User inactive');
      }
      await assertNotSecurityBlocked(user.email, deviceInfo.ip);
      if (isEmailVerificationEnabled() && user.emailVerified !== true) {
        logEvent('warn', 'auth.login.failed', {
          actor: { type: 'company', id: user.id, companyId: this.#companyUserId(user) },
          userId: user.id, reason: 'email_not_verified', durationMs: Date.now() - startedAt,
        });
        metricsRegistry.counter('auth_login_total', { type: 'company', outcome: 'rejected', reason: 'email_not_verified' });
        throw new HttpError(403, 'Email is not verified', {
          code: 'EMAIL_NOT_VERIFIED',
        });
      }

      await usersService.updateLoginSecurity(user.id, { 'security.loginAttempts': 0, 'security.lockedUntil': null, 'security.lastLoginAt': new Date() });
      const { accessToken, refreshToken } = await this.#createTokens(user, deviceInfo);
      await accessSecurity.recordAllowed(attempt, user.id);
      logEvent('info', 'auth.login.succeeded', {
        actor: { type: 'company', id: user.id, companyId: this.#companyUserId(user) },
        userId: user.id,
        companyId: this.#companyUserId(user),
        roles: user.roles ?? [],
        mustChangePassword: user.security?.mustChangePassword ?? false,
        durationMs: Date.now() - startedAt,
      });
      metricsRegistry.counter('auth_login_total', { type: 'company', outcome: 'success', reason: 'ok' });
      return {
        user: this.#publicUser(user),
        company: await this.#company(user),
        accessToken,
        refreshToken,
        mustChangePassword: user.security?.mustChangePassword ?? false,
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
      if (payload.type === 'employee') throw HttpError.unauthorized('Invalid refresh token');

      const oldId = Number(payload.jti);
      const session = await tokensService.validateSession(oldId);
      if (!session || Number(session.userId) !== Number(payload.id)) {
        throw HttpError.unauthorized('Session expired or revoked');
      }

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
      logEvent('info', 'auth.refresh.succeeded', {
        actor: { type: 'company', id: user.id, companyId: userId },
        userId: user.id,
        companyId: userId,
        audience,
        durationMs: Date.now() - startedAt,
      });
      metricsRegistry.counter('auth_refresh_total', { type: 'company', outcome: 'success', reason: 'ok' });
      return { accessToken, refreshToken: newRefreshToken };
    } catch (error) {
      const reason = error?.code ?? error?.message ?? 'refresh_failed';
      logEvent('warn', 'auth.refresh.failed', {
        actor: { type: 'company' },
        reason,
        errorCode: error?.code ?? null,
        durationMs: Date.now() - startedAt,
      });
      metricsRegistry.counter('auth_refresh_total', { type: 'company', outcome: 'rejected', reason });
      throw error;
    }
  }

  async logout(_userId, jti) {
    await tokensService.revokeSession(jti);
    logEvent('info', 'auth.logout.succeeded', {
      actor: { type: 'company', id: _userId },
      userId: _userId,
    });
    return { message: 'Logged out' };
  }

  /**
   * Solicita reset de contraseña. Genera un token y lo guarda con expiración.
   * Respuesta neutra: no revela si el correo existe.
   */
  async forgotPassword(email, deviceInfo = {}) {
    const startedAt = Date.now();
    const domain = emailDomain(normalizeEmail(email));
    const attempt = await passwordResetSecurity.assertAllowed(attemptContext(deviceInfo, {
      email,
      requestPath: deviceInfo.requestPath ?? '/foundation/auth/users/forgot-password',
      eventType: 'password_reset',
    }));

    try {
      const normalizedEmail = normalizeEmail(email);
      const user = await usersService.findByEmail(normalizedEmail);
      // Respuesta neutra siempre — no filtrar existencia de cuentas.
      if (!user) {
        await accessSecurity.recordAllowed(attempt, null);
        logEvent('info', 'auth.password_reset.requested', {
          actor: { type: 'company' }, found: false, emailSent: false, emailDomain: domain,
          durationMs: Date.now() - startedAt,
        });
        metricsRegistry.counter('auth_password_reset_total', { outcome: 'requested', reason: 'not_found' });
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
        logEvent('info', 'auth.password_reset.requested', {
          actor: { type: 'company', id: user.id },
          userId: user.id,
          found: true,
          emailSent,
          emailDomain: domain,
          durationMs: Date.now() - startedAt,
        });
        metricsRegistry.counter('auth_password_reset_total', { outcome: 'requested', reason: emailSent ? 'sent' : 'email_failed' });
      } catch (error) {
        logEvent('warn', 'auth.password_reset.email_failed', {
          userId: user.id,
          found: true,
          emailSent: false,
          errorCode: error?.code ?? 'EMAIL_SEND_FAILED',
          error: error?.message,
        });
      }

      await accessSecurity.recordAllowed(attempt, user.id);
      return { message: 'If the email exists, a reset link has been sent' };
    } catch (error) {
      await accessSecurity.recordFailedPasswordReset(attempt, error);
      throw error;
    }
  }

  /**
   * Restablece la contraseña usando el token de reset.
   */
  async resetPassword(token, newPassword, deviceInfo = {}) {
    const startedAt = Date.now();
    if (!token || !newPassword) throw HttpError.badRequest('Token and new password are required');
    const attempt = await passwordResetSecurity.assertAllowed(attemptContext(deviceInfo, {
      requestPath: deviceInfo.requestPath ?? '/foundation/auth/users/reset-password',
      eventType: 'password_reset',
    }));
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
      await accessSecurity.recordAllowed(attempt, user.id);
      logEvent('info', 'auth.password_reset.completed', {
        actor: { type: 'company', id: user.id },
        userId: user.id,
        durationMs: Date.now() - startedAt,
      });
      metricsRegistry.counter('auth_password_reset_total', { outcome: 'success', reason: 'ok' });
      return { message: 'Password reset successful' };
    } catch (error) {
      await accessSecurity.recordFailedPasswordReset(attempt, error);
      const reason = error?.code ?? error?.message ?? 'reset_failed';
      logEvent('warn', 'auth.password_reset.failed', {
        actor: { type: 'company' }, reason, errorCode: error?.code ?? null,
        durationMs: Date.now() - startedAt,
      });
      metricsRegistry.counter('auth_password_reset_total', { outcome: 'failed', reason });
      throw error;
    }
  }

  /**
   * Valida el OTP de activación. Devuelve tokens para dejar la sesión iniciada.
   */
  async verifyEmail(email, code, deviceInfo = {}) {
    const startedAt = Date.now();
    const fail = (reason, errorCode, userId = null, extra = {}) => {
      logEvent('warn', 'auth.email.verification.failed', {
        actor: { type: 'company', ...(userId ? { id: userId } : {}) },
        reason,
        errorCode,
        ...extra,
        durationMs: Date.now() - startedAt,
      });
      metricsRegistry.counter('auth_email_verification_total', { outcome: 'failed', reason });
    };
    if (!isEmailVerificationEnabled()) {
      fail('email_verification_disabled', 'EMAIL_VERIFICATION_DISABLED');
      throw new HttpError(400, 'Email verification is disabled', {
        code: 'EMAIL_VERIFICATION_DISABLED',
      });
    }

    const user = await usersService.findByEmailWithVerification(email);
    if (!user) {
      fail('user_not_found', 'OTP_INVALID');
      throw new HttpError(400, 'Invalid verification code', { code: 'OTP_INVALID' });
    }
    await assertNotSecurityBlocked(user.email, deviceInfo.ip);
    if (user.emailVerified === true) {
      fail('already_verified', 'EMAIL_ALREADY_VERIFIED', user.id);
      throw new HttpError(409, 'Email already verified', { code: 'EMAIL_ALREADY_VERIFIED' });
    }

    const verification = user.emailVerification ?? {};
    if (!verification.codeHash || !verification.expiresAt) {
      fail('invalid_code', 'OTP_INVALID', user.id);
      throw new HttpError(400, 'Invalid verification code', { code: 'OTP_INVALID' });
    }
    if (new Date(verification.expiresAt).getTime() < Date.now()) {
      fail('otp_expired', 'OTP_EXPIRED', user.id);
      throw new HttpError(400, 'Verification code expired', { code: 'OTP_EXPIRED' });
    }

    const config = getOtpConfig();
    const reserved = await usersService.incrementVerificationAttempts(user.id, config.maxAttempts);
    if (!reserved) {
      fail('otp_attempts_exceeded', 'OTP_ATTEMPTS_EXCEEDED', user.id, {
        attempts: verification.attempts ?? 0,
        maxAttempts: config.maxAttempts,
      });
      throw new HttpError(429, 'Too many verification attempts', { code: 'OTP_ATTEMPTS_EXCEEDED' });
    }

    const expected = hashCode(String(code));
    if (!safeEqual(expected, verification.codeHash)) {
      fail('otp_invalid', 'OTP_INVALID', user.id);
      throw new HttpError(400, 'Invalid verification code', { code: 'OTP_INVALID' });
    }

    await usersService.markEmailVerified(user.id);
    const { accessToken, refreshToken } = await this.#createTokens(
      { ...user, emailVerified: true },
      deviceInfo,
    );
    logEvent('info', 'auth.email.verified', {
      actor: { type: 'company', id: user.id, companyId: this.#companyUserId(user) },
      userId: user.id,
      companyId: this.#companyUserId(user),
      durationMs: Date.now() - startedAt,
    });
    metricsRegistry.counter('auth_email_verification_total', { outcome: 'success', reason: 'ok' });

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
    logEvent('info', 'auth.email.verification.resent', {
      actor: { type: 'company', id: user.id },
      userId: user.id,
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
      logEvent('warn', 'auth.legal.acceptance_record_failed', {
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
