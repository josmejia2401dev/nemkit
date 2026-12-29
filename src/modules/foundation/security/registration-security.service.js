'use strict';

const { HttpError, RequestContext } = require('../internal');
const { getGeolocation, getLogger } = require('../context');
const { getEffectiveSecurityConfig } = require('./security.config');
const { blockedEmailService } = require('./blocked-emails/blocked-email.service');
const { blockedIpService } = require('./blocked-ips/blocked-ip.service');
const { securityExceptionService } = require('./security-exceptions/security-exception.service');
const { registrationAuditService } = require('./registration-audit/registration-audit.service');
const { turnstileService } = require('./turnstile.service');
const {
  REGISTRATION_DECISION,
  REGISTRATION_REASON,
  REGISTRATION_REASONS,
  AUDIT_EVENT,
  BOT_SIGNAL,
} = require('./security.constants');
const {
  normalizeEmail,
  emailDomain,
  normalizeIp,
  subnetKey,
  truncate,
  isDisposableEmail,
  resolveCountryDecision,
  resolveAuditEventType,
} = require('./security.utils');

function reject(statusCode, message, code, extra = {}) {
  const error = new HttpError(statusCode, message, { code });
  Object.assign(error, extra);
  return error;
}

let geoip = null;
let geoipLoaded = false;
let dbip = null;
let dbipLoaded = false;

/**
 * Fallback legado de geolocalización con `geoip-lite` (dependencia opcional).
 * Solo se usa si el snapshot local de DB-IP no está disponible.
 */
function countryFromLegacyGeoip(ip) {
  if (!ip) return { country: null, source: null };
  if (!geoipLoaded) {
    geoipLoaded = true;
    try { geoip = require('geoip-lite'); } catch { geoip = null; }
  }
  if (!geoip) return { country: null, source: null };
  try {
    const record = geoip.lookup(ip);
    return { country: record?.country ?? null, source: 'geoip-lite' };
  } catch {
    return { country: null, source: null };
  }
}

/**
 * Resolución local de país. Prioriza el snapshot DB-IP Lite (MMDB) incluido;
 * `geoip-lite` queda como respaldo únicamente si el snapshot no está
 * disponible. Si el resolvedor inyectado existe, se usa antes que todo.
 */
function countryFromGeoip(ip) {
  if (!ip) return { country: null, source: null };
  if (!dbipLoaded) {
    dbipLoaded = true;
    try { dbip = require('../../../packages/adapters/geoip'); } catch { dbip = null; }
  }
  if (typeof dbip?.isAvailable === 'function' && dbip.isAvailable()) {
    const resolved = dbip.resolveCountry(ip);
    return { country: resolved?.country ?? null, source: resolved?.source ?? 'dbip-lite' };
  }
  return countryFromLegacyGeoip(ip);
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
   * @param {'registration'|'login'} [input.eventType]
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

      if (!exempt) {
        const resolved = await this.#resolveCountry(attempt.ip);
        attempt.country = resolved.country;
        attempt.countrySource = resolved.source;

        if (resolveCountryDecision(config.allowedCountries, attempt.country) === 'reject') {
          const code = attempt.country
            ? REGISTRATION_REASON.COUNTRY_NOT_ALLOWED
            : REGISTRATION_REASON.COUNTRY_UNKNOWN;
          const error = reject(403, 'Access is not available in your region', code);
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
      if (!error.skipAudit) {
        await this.#audit(attempt, {
          decision: REGISTRATION_DECISION.REJECTED,
          reasonCode: this.#reasonCode(error, attempt.eventType),
          reasonDetail: error.reasonDetail ?? error.message,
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
    return {
      eventType: resolveAuditEventType(input.eventType, input.requestPath),
      email,
      emailDomain: emailDomain(email),
      ip,
      subnet: subnetKey(ip),
      country: null,
      countrySource: null,
      userAgent: truncate(input.userAgent, 512),
      requestPath: truncate(input.requestPath ?? '/register', 128),
      requestId: truncate(RequestContext.getRequestId(), 128),
      captchaRequired: true,
      captchaSuccess: false,
      captchaError: null,
    };
  }

  async #resolveCountry(ip) {
    const geolocation = getGeolocation();
    if (typeof geolocation?.resolveCountry !== 'function') {
      return countryFromGeoip(ip);
    }

    try {
      const resolved = await geolocation.resolveCountry(ip);
      const country = typeof resolved === 'string' ? resolved : resolved?.country;
      const source = typeof resolved === 'object' && resolved?.source ? resolved.source : 'geolocation';
      const normalized = String(country ?? '').trim().toUpperCase();
      return /^[A-Z]{2}$/.test(normalized)
        ? { country: normalized, source }
        : { country: null, source: null };
    } catch (error) {
      try {
        getLogger().warn('Geolocation resolution failed', { error: error?.message });
      } catch { /* logger no disponible */ }
      return { country: null, source: null };
    }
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
      try {
        getLogger().warn('Registration audit could not be stored', { error: error?.message });
      } catch { /* logger no disponible */ }
    }
  }
}

module.exports = {
  RegistrationSecurityService,
  registrationSecurity: new RegistrationSecurityService(),
  countryFromGeoip,
};
