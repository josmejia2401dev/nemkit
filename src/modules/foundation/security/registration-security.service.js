'use strict';

const { HttpError, RequestContext } = require('../internal');
const { getGeolocation, getLogger } = require('../context');
const { getEffectiveSecurityConfig } = require('./security.config');
const { blockedEmailService } = require('./blocked-emails/blocked-email.service');
const { blockedIpService } = require('./blocked-ips/blocked-ip.service');
const { securityExceptionService } = require('./security-exceptions/security-exception.service');
const { registrationAuditService } = require('./registration-audit/registration-audit.service');
const { rateLimitService } = require('./rate-limit.service');
const { turnstileService } = require('./turnstile.service');
const {
  REGISTRATION_DECISION,
  REGISTRATION_REASON,
  REGISTRATION_REASONS,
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
} = require('./security.utils');

function reject(statusCode, message, code, extra = {}) {
  const error = new HttpError(statusCode, message, { code });
  Object.assign(error, extra);
  return error;
}

let geoip = null;
let geoipLoaded = false;
let warnedUntrustedClientIp = false;

/**
 * Avisa una sola vez si la geocerca está activa pero el proyecto no declaró
 * cómo llegar al cliente detrás del proxy: en ese caso todas las peticiones
 * se ven con la IP del proxy (Docker, Render, Tailscale) y el país no se
 * resuelve, así que el registro se rechaza con `COUNTRY_UNKNOWN`.
 */
function warnIfClientIpUntrusted(config) {
  if (warnedUntrustedClientIp) return;
  if (!config.geoEnabled || config.trustProxy || config.trustEdgeHeaders) return;
  warnedUntrustedClientIp = true;
  try {
    getLogger().warn(
      'Geofence activo sin SECURITY_TRUST_PROXY ni SECURITY_TRUST_EDGE_HEADERS: '
      + 'la IP del cliente será la del proxy y el registro se rechazará por país desconocido',
    );
  } catch { /* logger no disponible */ }
}

/**
 * Fallback local de geolocalización. `geoip-lite` es una dependencia opcional:
 * si el proyecto no la instala, la geocerca solo puede resolverse por cabecera
 * de borde o por el resolvedor inyectado en `createFoundation`.
 */
function countryFromGeoip(ip) {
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

class RegistrationSecurityService {
  /**
   * Evalúa un intento de registro y lanza HttpError si debe rechazarse.
   * Toda decisión rechazada queda auditada antes de propagar el error.
   *
   * @param {Object} input
   * @param {string} input.email
   * @param {string|null} input.ip
   * @param {string|null} input.edgeCountry — país resuelto por cabecera de borde
   * @param {string|null} input.userAgent
   * @param {string|null} input.turnstileToken
   * @param {string} [input.requestPath]
   * @returns {Promise<Object>} intento evaluado para auditar el resultado final
   */
  async assertAllowed(input = {}) {
    const config = await getEffectiveSecurityConfig();
    const attempt = this.#buildAttempt(input);

    warnIfClientIpUntrusted(config);

    try {
      if (!config.enabled) return attempt;

      // Excepción de soporte: anula listas negras y geocerca, nunca los límites
      // de intentos ni el captcha.
      const exempt = await securityExceptionService.findMatch({
        email: attempt.email,
        ip: attempt.ip,
      });

      if (attempt.ip && !exempt) {
        const blocked = await blockedIpService.findBlocking(attempt.ip);
        if (blocked) {
          throw reject(403, 'Registration not allowed', REGISTRATION_REASON.IP_BLOCKED);
        }
      }

      if (attempt.ip) {
        this.#checkRate(
          `register:ip:${attempt.ip}`,
          config.rateLimit.ip,
          config.rateLimit.windowMs,
          REGISTRATION_REASON.RATE_LIMIT_IP,
        );
      }
      if (attempt.email) {
        this.#checkRate(
          `register:email:${attempt.email}`,
          config.rateLimit.email,
          config.rateLimit.windowMs,
          REGISTRATION_REASON.RATE_LIMIT_EMAIL,
        );
      }
      if (attempt.subnet) {
        this.#checkRate(
          `register:subnet:${attempt.subnet}`,
          config.rateLimit.subnet,
          config.rateLimit.windowMs,
          REGISTRATION_REASON.RATE_LIMIT_SUBNET,
        );
      }

      if (config.geoEnabled && !exempt) {
        const resolved = await this.#resolveCountry(attempt.ip, input.edgeCountry);
        attempt.country = resolved.country;
        attempt.countrySource = resolved.source;

        if (resolveCountryDecision(config, attempt.country) === 'reject') {
          const code = attempt.country
            ? REGISTRATION_REASON.COUNTRY_NOT_ALLOWED
            : REGISTRATION_REASON.COUNTRY_UNKNOWN;
          throw reject(403, 'Registration is not available in your region', code);
        }
      }

      if (attempt.email && !exempt) {
        const blocked = await blockedEmailService.findBlocking(attempt.email);
        if (blocked) {
          const code = blocked.kind === 'domain'
            ? REGISTRATION_REASON.DOMAIN_BLOCKED
            : REGISTRATION_REASON.EMAIL_BLOCKED;
          throw reject(403, 'Registration not allowed', code);
        }
      }

      if (config.captchaRequired) {
        attempt.captchaRequired = true;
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
          const code = result.errorCode === 'missing-token'
            ? REGISTRATION_REASON.CAPTCHA_REQUIRED
            : REGISTRATION_REASON.CAPTCHA_FAILED;
          throw reject(403, 'Challenge verification failed', code, {
            reasonDetail: result.errorCode,
          });
        }
      }

      return attempt;
    } catch (error) {
      await this.#audit(attempt, {
        decision: REGISTRATION_DECISION.REJECTED,
        reasonCode: this.#reasonCode(error),
        reasonDetail: error.reasonDetail ?? error.message,
      });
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

  /** Audita una falla posterior a la evaluación (p. ej. correo duplicado). */
  recordFailedCreation(attempt, error) {
    return this.#audit(attempt, {
      decision: REGISTRATION_DECISION.REJECTED,
      reasonCode: REGISTRATION_REASON.REGISTRATION_FAILED,
      reasonDetail: truncate(error?.message ?? 'Registration failed', 500),
    });
  }

  #buildAttempt(input) {
    const email = normalizeEmail(input.email);
    const ip = normalizeIp(input.ip);
    return {
      email,
      emailDomain: emailDomain(email),
      ip,
      subnet: subnetKey(ip),
      country: null,
      countrySource: null,
      userAgent: truncate(input.userAgent, 512),
      requestPath: truncate(input.requestPath ?? '/register', 128),
      requestId: truncate(RequestContext.getRequestId(), 128),
      captchaRequired: false,
      captchaSuccess: false,
      captchaError: null,
    };
  }

  #checkRate(key, limit, windowMs, code) {
    const result = rateLimitService.hit(key, { limit, windowMs });
    if (result.allowed) return;
    throw reject(429, 'Too many attempts', code, {
      retryAfterSeconds: result.retryAfterSeconds,
    });
  }

  async #resolveCountry(ip, edgeCountry) {
    const fromEdge = String(edgeCountry ?? '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(fromEdge)) {
      return { country: fromEdge, source: 'edge-header' };
    }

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

  #reasonCode(error) {
    return REGISTRATION_REASONS.includes(error?.code)
      ? error.code
      : REGISTRATION_REASON.REGISTRATION_FAILED;
  }

  /** Señales de automatización que el panel usa para filtrar "solo bots". */
  #signals(attempt, result) {
    const signals = new Set();
    if (attempt.captchaRequired && !attempt.captchaSuccess) {
      signals.add(BOT_SIGNAL.CAPTCHA_FAILED);
    }
    if (['RATE_LIMIT_IP', 'RATE_LIMIT_EMAIL', 'RATE_LIMIT_SUBNET'].includes(result.reasonCode)) {
      signals.add(BOT_SIGNAL.RATE_LIMIT);
    }
    if (['IP_BLOCKED', 'EMAIL_BLOCKED', 'DOMAIN_BLOCKED'].includes(result.reasonCode)) {
      signals.add(BOT_SIGNAL.BLOCKED);
    }
    if (['COUNTRY_NOT_ALLOWED', 'COUNTRY_UNKNOWN'].includes(result.reasonCode)) {
      signals.add(BOT_SIGNAL.COUNTRY_BLOCKED);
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
};
