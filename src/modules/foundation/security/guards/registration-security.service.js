'use strict';

const { HttpError, RequestContext, metricsRegistry } = require('../../internal');
const { logEvent } = require('../../event-log');
const { getEffectiveSecurityConfig } = require('../config/security.config');
const { blockedEmailService } = require('../blocked-emails/blocked-emails.service');
const { blockedIpService } = require('../blocked-ips/blocked-ips.service');
const { securityExceptionService } = require('../security-exceptions/security-exceptions.service');
const { registrationAuditService } = require('../registration-audit/registration-audit.service');
const { geoIpService } = require('../geo-ips/geo-ips.service');
const { turnstileService } = require('./turnstile.service');
const {
  REGISTRATION_DECISION,
  REGISTRATION_REASON,
  REGISTRATION_REASONS,
  AUDIT_EVENT,
  BOT_SIGNAL,
  COUNTRY_SOURCES,
} = require('../shared/security.constants');
const {
  normalizeAlpha2,
  normalizeEmail,
  emailDomain,
  normalizeIp,
  subnetKey,
  truncate,
  isDisposableEmail,
  resolveCountryDecision,
  resolveAuditEventType,
} = require('../shared/security.utils');

function reject(statusCode, message, code, extra = {}) {
  const error = new HttpError(statusCode, message, { code });
  Object.assign(error, extra);
  return error;
}

class RegistrationSecurityService {
  /**
   * Evalúa un intento de registro o inicio de sesión y lanza HttpError si debe
   * rechazarse.
   *
   * La capa siempre está activa y Turnstile siempre se exige. Los rechazos
   * por país no generan intento: fuera de la lista no hay nada que auditar.
   *
   * @param {Object} input
   * @param {string} input.email
   * @param {string|null} input.ip
   * @param {string|null} input.userAgent
   * @param {string|null} input.turnstileToken
   * @param {string} [input.requestPath]
   * @param {'registration'|'login'|'password_reset'} [input.eventType]
   * @param {string|null} [input.country] — ISO-2 declarado/detectado por el cliente
   * @param {string|null} [input.countrySource]
   * @param {string|null} [input.region]
   * @param {string|null} [input.locale]
   * @param {string|null} [input.timezone]
   * @returns {Promise<Object>} intento evaluado para auditar el resultado final
   */
  async assertAllowed(input = {}) {
    const config = await getEffectiveSecurityConfig();
    if (!config.turnstile.secret) {
      const error = reject(500, 'Security verification is not configured', 'TURNSTILE_NOT_CONFIGURED');
      error.skipAudit = true;
      throw error;
    }

    const attempt = this.#buildAttempt(input);

    try {
      // Excepción de soporte: anula listas negras y geocerca, nunca el captcha.
      const exempt = await securityExceptionService.findMatch({
        email: attempt.email,
        ip: attempt.ip,
      });

      if (attempt.ip && !exempt) {
        const blocked = await blockedIpService.findBlocking(attempt.ip);
        if (blocked) {
          throw reject(403, 'Access not allowed', REGISTRATION_REASON.IP_BLOCKED);
        }
      }

      // La geocerca por país se aplica solo al registro. En login y
      // recuperación de contraseña el país es telemetría opcional.
      if (!exempt && attempt.eventType === AUDIT_EVENT.REGISTRATION) {
        if (resolveCountryDecision(config.allowedCountries, attempt.country) === 'reject') {
          const code = attempt.country
            ? REGISTRATION_REASON.COUNTRY_NOT_ALLOWED
            : REGISTRATION_REASON.COUNTRY_UNKNOWN;
          const error = reject(
            403,
            attempt.country
              ? 'Access is not available in your region'
              : 'Country could not be determined',
            code,
          );
          error.skipAudit = true;
          throw error;
        }
      }

      if (attempt.email && !exempt) {
        const blocked = await blockedEmailService.findBlocking(attempt.email);
        if (blocked) {
          const code = blocked.kind === 'domain'
            ? REGISTRATION_REASON.DOMAIN_BLOCKED
            : REGISTRATION_REASON.EMAIL_BLOCKED;
          throw reject(403, 'Access not allowed', code);
        }
      }

      const result = await turnstileService.verify({
        secret: config.turnstile.secret,
        token: input.turnstileToken,
        ip: attempt.ip,
        action: config.turnstile.action,
        hostnames: config.turnstile.hostnames,
        timeoutMs: config.turnstile.timeoutMs,
      });
      attempt.captchaSuccess = result.success;
      attempt.captchaError = result.errorCode;
      if (!result.success) {
        const missing = result.errorCode === 'missing-token';
        const code = missing
          ? REGISTRATION_REASON.CAPTCHA_REQUIRED
          : REGISTRATION_REASON.CAPTCHA_FAILED;
        throw reject(403, missing ? 'Challenge verification required' : 'Challenge verification failed', code, {
          reasonDetail: result.errorCode,
        });
      }

      return attempt;
    } catch (error) {
      const reason = error?.code ?? REGISTRATION_REASON.REGISTRATION_FAILED;
      logEvent('warn', 'security.request.rejected', {
        eventType: attempt.eventType,
        requestPath: attempt.requestPath,
        reason,
        errorCode: error?.code ?? null,
        reasonDetail: truncate(error?.reasonDetail ?? error?.message ?? '', 200),
        ip: attempt.ip,
        emailDomain: attempt.emailDomain,
        country: attempt.country,
        captchaError: attempt.captchaError,
        skipAudit: error?.skipAudit === true,
      });
      metricsRegistry.counter('security_rejections_total', { reason, eventType: attempt.eventType });
      if (!error.skipAudit) {
        await this.#audit(attempt, {
          decision: REGISTRATION_DECISION.REJECTED,
          reasonCode: this.#reasonCode(error, attempt.eventType),
          reasonDetail: error.reasonDetail ?? error.message,
        });
      } else {
        // Los rechazos por país no van a la auditoría de seguridad, pero sí
        // alimentan las observaciones geográficas.
        await geoIpService.record(attempt, {
          decision: REGISTRATION_DECISION.REJECTED,
          reasonCode: this.#reasonCode(error, attempt.eventType),
        });
      }
      throw error;
    }
  }

  /** Audita un registro creado correctamente. */
  recordAllowed(attempt, userId) {
    return this.#audit(attempt, {
      decision: REGISTRATION_DECISION.ALLOWED,
      reasonCode: REGISTRATION_REASON.OK,
      reasonDetail: '',
      userId,
    });
  }

  /** Audita una falla posterior a la evaluación del registro (p. ej. correo duplicado). */
  recordFailedCreation(attempt, error) {
    return this.#audit(attempt, {
      decision: REGISTRATION_DECISION.REJECTED,
      reasonCode: REGISTRATION_REASON.REGISTRATION_FAILED,
      reasonDetail: truncate(error?.message ?? 'Registration failed', 500),
    });
  }

  /** Audita una falla posterior a la evaluación del login. */
  recordFailedLogin(attempt, error) {
    return this.#audit(attempt, {
      decision: REGISTRATION_DECISION.REJECTED,
      reasonCode: REGISTRATION_REASON.LOGIN_FAILED,
      reasonDetail: truncate(error?.message ?? 'Login failed', 500),
    });
  }

  /** Audita una falla posterior a la evaluación de recuperación de contraseña. */
  recordFailedPasswordReset(attempt, error) {
    return this.#audit(attempt, {
      decision: REGISTRATION_DECISION.REJECTED,
      reasonCode: REGISTRATION_REASON.PASSWORD_RESET_FAILED,
      reasonDetail: truncate(error?.message ?? 'Password reset failed', 500),
    });
  }

  #buildAttempt(input) {
    const email = normalizeEmail(input.email);
    const ip = normalizeIp(input.ip);
    const country = normalizeAlpha2(input.country);
    const countrySource = COUNTRY_SOURCES.includes(input.countrySource)
      ? input.countrySource
      : (country ? 'client' : null);
    return {
      eventType: resolveAuditEventType(input.eventType, input.requestPath),
      email,
      emailDomain: emailDomain(email),
      ip,
      subnet: subnetKey(ip),
      country,
      countrySource,
      region: truncate(input.region, 120) || null,
      locale: truncate(input.locale, 35) || null,
      timezone: truncate(input.timezone, 64) || null,
      userAgent: truncate(input.userAgent, 512),
      requestPath: truncate(input.requestPath ?? '/register', 128),
      requestId: truncate(RequestContext.getRequestId(), 128),
      captchaRequired: true,
      captchaSuccess: false,
      captchaError: null,
    };
  }

  #reasonCode(error, eventType) {
    if (REGISTRATION_REASONS.includes(error?.code)) return error.code;
    if (eventType === AUDIT_EVENT.LOGIN) return REGISTRATION_REASON.LOGIN_FAILED;
    if (eventType === AUDIT_EVENT.PASSWORD_RESET) return REGISTRATION_REASON.PASSWORD_RESET_FAILED;
    return REGISTRATION_REASON.REGISTRATION_FAILED;
  }

  /** Señales de automatización que el panel usa para filtrar "solo bots". */
  #signals(attempt, result) {
    const signals = new Set();
    if (attempt.captchaRequired && !attempt.captchaSuccess) {
      signals.add(BOT_SIGNAL.CAPTCHA_FAILED);
    }
    if (['IP_BLOCKED', 'EMAIL_BLOCKED', 'DOMAIN_BLOCKED'].includes(result.reasonCode)) {
      signals.add(BOT_SIGNAL.BLOCKED);
    }
    if (!attempt.userAgent) signals.add(BOT_SIGNAL.EMPTY_USER_AGENT);
    if (attempt.email && isDisposableEmail(attempt.email)) {
      signals.add(BOT_SIGNAL.DISPOSABLE_EMAIL);
    }
    return [...signals];
  }

  async #audit(attempt, result) {
    try {
      await registrationAuditService.record({
        ...attempt,
        ...result,
        signals: this.#signals(attempt, result),
      });
    } catch (error) {
      logEvent('warn', 'security.audit.store_failed', { error: error?.message });
    }
    await geoIpService.record(attempt, result);
  }
}

const accessSecurity = new RegistrationSecurityService();

module.exports = {
  RegistrationSecurityService,
  registrationSecurity: accessSecurity,
};
