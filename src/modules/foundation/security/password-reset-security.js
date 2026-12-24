'use strict';

const { HttpError } = require('../internal');
const { getLogger } = require('../context');
const { getEffectiveSecurityConfig } = require('./security.config');
const { turnstileService } = require('./turnstile.service');
const { blockedIpService } = require('./blocked-ips/blocked-ip.service');
const { normalizeEmail, normalizeIp } = require('./security.utils');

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

  constructor(options = {}) {
    this.#emailLimiter = options.emailLimiter ?? createRateLimiter({
      windowMs: PASSWORD_RESET_WINDOW_MS,
      max: PASSWORD_RESET_EMAIL_MAX,
    });
    this.#ipLimiter = options.ipLimiter ?? createRateLimiter({
      windowMs: PASSWORD_RESET_WINDOW_MS,
      max: PASSWORD_RESET_IP_MAX,
    });
  }

  /**
   * Barrera transversal para forgot/reset/change password: Turnstile, IP
   * bloqueada y rate limit por email/IP. Lanza HttpError con código estable.
   *
   * @param {Object} input
   * @param {string} [input.email]
   * @param {string|null} [input.ip]
   * @param {string|null} [input.userAgent]
   * @param {string|null} [input.turnstileToken]
   * @param {string} [input.requestPath]
   * @param {string} [input.eventType]
   */
  async assertAllowed(input = {}) {
    const eventType = input.eventType ?? 'password_reset';
    const requestPath = String(input.requestPath ?? '/foundation/auth/password-reset').slice(0, 128);
    const email = input.email ? normalizeEmail(input.email) : '';
    const normalizedIp = normalizeIp(input.ip);
    const ip = normalizedIp ?? (input.ip ? String(input.ip).trim().slice(0, 64) : null);
    const logMeta = {
      eventType,
      requestPath,
      ip,
      hasEmail: Boolean(email),
    };

    const config = await getEffectiveSecurityConfig();
    if (!config.turnstile.secret) {
      log('warn', 'Password reset security is not configured', logMeta);
      throw reject(500, 'Security verification is not configured', 'TURNSTILE_NOT_CONFIGURED');
    }

    const turnstileToken = typeof input.turnstileToken === 'string'
      ? input.turnstileToken.trim()
      : '';
    if (!turnstileToken) {
      log('warn', 'Password reset challenge missing', { ...logMeta, code: 'CAPTCHA_REQUIRED' });
      throw reject(403, 'Challenge verification required', 'CAPTCHA_REQUIRED');
    }

    const result = await turnstileService.verify({
      secret: config.turnstile.secret,
      token: turnstileToken,
      ip,
      action: config.turnstile.action,
      hostnames: config.turnstile.hostnames,
      timeoutMs: config.turnstile.timeoutMs,
    });
    if (!result.success) {
      const required = result.errorCode === 'missing-token';
      const code = required ? 'CAPTCHA_REQUIRED' : 'CAPTCHA_FAILED';
      log('warn', 'Password reset challenge rejected', { ...logMeta, code, reason: result.errorCode });
      throw reject(
        403,
        required ? 'Challenge verification required' : 'Challenge verification failed',
        code,
        { reasonDetail: result.errorCode ?? null },
      );
    }

    if (ip) {
      const blocked = await blockedIpService.findBlocking(ip);
      if (blocked) {
        log('warn', 'Password reset blocked by IP', { ...logMeta, code: 'IP_BLOCKED' });
        throw reject(403, 'Access not allowed', 'IP_BLOCKED');
      }
    }

    if (email) {
      const emailResult = this.#emailLimiter.consume(`email:${email}`);
      if (!emailResult.allowed) {
        const retryAfterSeconds = Math.max(1, Math.ceil(emailResult.retryAfterMs / 1000));
        log('warn', 'Password reset rate limit exceeded by email', {
          ...logMeta,
          code: 'TOO_MANY_REQUESTS',
          retryAfterSeconds,
        });
        throw reject(429, 'Too many requests', 'TOO_MANY_REQUESTS', { retryAfterSeconds });
      }
    }

    if (ip) {
      const ipResult = this.#ipLimiter.consume(`ip:${ip}`);
      if (!ipResult.allowed) {
        const retryAfterSeconds = Math.max(1, Math.ceil(ipResult.retryAfterMs / 1000));
        log('warn', 'Password reset rate limit exceeded by IP', {
          ...logMeta,
          code: 'TOO_MANY_REQUESTS',
          retryAfterSeconds,
        });
        throw reject(429, 'Too many requests', 'TOO_MANY_REQUESTS', { retryAfterSeconds });
      }
    }

    log('info', 'Password reset security allowed', logMeta);
    return { allowed: true, email: email || null, ip, eventType, requestPath };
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
