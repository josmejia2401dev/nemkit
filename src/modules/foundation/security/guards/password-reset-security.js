'use strict';

const { HttpError } = require('../../internal');
const { getLogger } = require('../../context');
const { normalizeEmail } = require('../shared/security.utils');

const PASSWORD_RESET_WINDOW_MS = 15 * 60 * 1000;
const PASSWORD_RESET_EMAIL_MAX = 3;
const PASSWORD_RESET_IP_MAX = 10;

function reject(statusCode, message, code, extra = {}) {
  const error = new HttpError(statusCode, message, { code });
  Object.assign(error, extra);
  return error;
}

function safeLogger() {
  try {
    return getLogger();
  } catch {
    return null;
  }
}

function log(level, message, meta) {
  const logger = safeLogger();
  if (!logger || typeof logger[level] !== 'function') return;
  try {
    logger[level](message, meta);
  } catch { /* logger no disponible */ }
}

/**
 * Rate limiter en memoria con ventana deslizante y limpieza perezosa.
 * Testeable mediante `now`. No registra los rechazos como intentos nuevos.
 *
 * @param {{ windowMs?: number, max?: number, now?: () => number }} [options]
 */
function createRateLimiter({ windowMs = PASSWORD_RESET_WINDOW_MS, max = 3, now = () => Date.now() } = {}) {
  const entries = new Map();
  let lastCleanupAt = 0;

  function cleanup(nowMs) {
    if (entries.size === 0) return;
    const interval = Math.min(windowMs, 60 * 1000);
    if (nowMs - lastCleanupAt < interval) return;
    lastCleanupAt = nowMs;
    const cutoff = nowMs - windowMs;
    for (const [key, timestamps] of entries) {
      const recent = timestamps.filter((timestamp) => timestamp > cutoff);
      if (recent.length === 0) entries.delete(key);
      else entries.set(key, recent);
    }
  }

  function consume(key, timestamp = now()) {
    cleanup(timestamp);
    const cutoff = timestamp - windowMs;
    const stored = entries.get(key) ?? [];
    const recent = stored.filter((entry) => entry > cutoff);

    if (recent.length >= max) {
      entries.set(key, recent);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(0, recent[0] + windowMs - timestamp),
      };
    }

    recent.push(timestamp);
    entries.set(key, recent);
    return {
      allowed: true,
      remaining: max - recent.length,
      retryAfterMs: 0,
    };
  }

  return {
    consume,
    check: consume,
    reset(key) {
      if (key === undefined) entries.clear();
      else entries.delete(key);
    },
    get size() { return entries.size; },
    windowMs,
    max,
  };
}

class PasswordResetSecurityService {
  #emailLimiter;
  #ipLimiter;
  #security;

  constructor(options = {}) {
    this.#emailLimiter = options.emailLimiter ?? createRateLimiter({
      windowMs: PASSWORD_RESET_WINDOW_MS,
      max: PASSWORD_RESET_EMAIL_MAX,
    });
    this.#ipLimiter = options.ipLimiter ?? createRateLimiter({
      windowMs: PASSWORD_RESET_WINDOW_MS,
      max: PASSWORD_RESET_IP_MAX,
    });
    this.#security = options.security ?? null;
  }

  /**
   * Barrera transversal para forgot/reset/change password. Comparte el mismo
   * flujo de validación que login y registro (Turnstile, excepciones, IP y
   * correo/dominio bloqueados, país permitido y auditoría) y añade el límite
   * de intentos propio de recuperación de contraseña.
   *
   * @param {Object} input
   * @param {string} [input.email]
   * @param {string|null} [input.ip]
   * @param {string|null} [input.userAgent]
   * @param {string|null} [input.turnstileToken]
   * @param {string|null} [input.country]
   * @param {string|null} [input.countrySource]
   * @param {string|null} [input.region]
   * @param {string|null} [input.locale]
   * @param {string|null} [input.timezone]
   * @param {string} [input.requestPath]
   * @param {string} [input.eventType]
   * @returns {Promise<Object>} intento evaluado para auditar el resultado final
   */
  async assertAllowed(input = {}) {
    const eventType = input.eventType ?? 'password_reset';
    const requestPath = String(input.requestPath ?? '/foundation/auth/password-reset').slice(0, 128);
    const email = input.email ? normalizeEmail(input.email) : '';
    const logMeta = {
      eventType,
      requestPath,
      ip: input.ip ?? null,
      hasEmail: Boolean(email),
    };

    let attempt;
    // Require diferido: evita cargar modelos/contexto al importar solo el rate limiter.
    const security = this.#security ?? require('./registration-security.service').registrationSecurity;
    try {
      attempt = await security.assertAllowed({
        email: input.email ?? '',
        ip: input.ip ?? null,
        userAgent: input.userAgent ?? null,
        turnstileToken: input.turnstileToken,
        country: input.country,
        countrySource: input.countrySource,
        region: input.region,
        locale: input.locale,
        timezone: input.timezone,
        requestPath,
        eventType,
      });
    } catch (error) {
      log('warn', 'Password reset security rejected', {
        ...logMeta,
        code: error?.code ?? null,
      });
      throw error;
    }

    if (attempt.email) {
      const emailResult = this.#emailLimiter.consume(`email:${attempt.email}`);
      if (!emailResult.allowed) {
        const retryAfterSeconds = Math.max(1, Math.ceil(emailResult.retryAfterMs / 1000));
        const error = reject(429, 'Too many requests', 'TOO_MANY_REQUESTS', { retryAfterSeconds });
        await security.recordFailedPasswordReset(attempt, error);
        log('warn', 'Password reset rate limit exceeded by email', {
          ...logMeta,
          code: 'TOO_MANY_REQUESTS',
          retryAfterSeconds,
        });
        throw error;
      }
    }

    if (attempt.ip) {
      const ipResult = this.#ipLimiter.consume(`ip:${attempt.ip}`);
      if (!ipResult.allowed) {
        const retryAfterSeconds = Math.max(1, Math.ceil(ipResult.retryAfterMs / 1000));
        const error = reject(429, 'Too many requests', 'TOO_MANY_REQUESTS', { retryAfterSeconds });
        await security.recordFailedPasswordReset(attempt, error);
        log('warn', 'Password reset rate limit exceeded by IP', {
          ...logMeta,
          code: 'TOO_MANY_REQUESTS',
          retryAfterSeconds,
        });
        throw error;
      }
    }

    log('info', 'Password reset security allowed', {
      ...logMeta,
      ip: attempt.ip ?? logMeta.ip,
    });
    return { ...attempt, allowed: true, eventType, requestPath };
  }

  /** Utilidad para pruebas: limpia los contadores en memoria. */
  resetRateLimits() {
    this.#emailLimiter.reset();
    this.#ipLimiter.reset();
  }
}

module.exports = {
  PasswordResetSecurityService,
  passwordResetSecurity: new PasswordResetSecurityService(),
  createRateLimiter,
  PASSWORD_RESET_WINDOW_MS,
  PASSWORD_RESET_EMAIL_MAX,
  PASSWORD_RESET_IP_MAX,
};
