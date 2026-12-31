'use strict';

const { getEnv } = require('../../context');
const { logEvent } = require('../../event-log');
const { metricsRegistry } = require('../../internal');

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** URL configurada por el proyecto; se relee en cada verificación. */
function resolveVerifyUrl() {
  try {
    return getEnv().TURNSTILE_VERIFY_URL || SITEVERIFY_URL;
  } catch {
    return SITEVERIFY_URL;
  }
}

/**
 * Verificación server-side de Cloudflare Turnstile.
 *
 * Política: fail closed. Si Cloudflare no responde dentro del timeout, el
 * registro se rechaza; nunca se asume que el usuario es humano.
 */
class TurnstileService {
  #verifyUrl;
  #fetchImpl;

  /**
   * @param {Object} [options]
   * @param {string} [options.verifyUrl] — override explícito para pruebas
   * @param {Function} [options.fetchImpl] — implementación de fetch para pruebas
   */
  constructor(options = {}) {
    this.#verifyUrl = options?.verifyUrl ?? null;
    this.#fetchImpl = options?.fetchImpl ?? null;
  }

  /**
   * @param {Object} options
   * @param {string} options.secret
   * @param {string} options.token
   * @param {string|null} options.ip
   * @param {string} options.action
   * @param {string[]} options.hostnames
   * @param {number} options.timeoutMs
   * @returns {Promise<{success:boolean, errorCode:string|null, hostname:string|null, action:string|null}>}
   */
  async verify({ secret, token, ip, action, hostnames = [], timeoutMs = 3000 }) {
    if (!secret) {
      return { success: false, errorCode: 'missing-secret', hostname: null, action: null };
    }
    if (!token || typeof token !== 'string') {
      return { success: false, errorCode: 'missing-token', hostname: null, action: null };
    }

    const body = new URLSearchParams({
      secret,
      response: token.slice(0, 2048),
      idempotency_key: this.#idempotencyKey(),
    });
    if (ip) body.set('remoteip', ip);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const verifyUrl = this.#verifyUrl || resolveVerifyUrl();

    try {
      const fetchImpl = this.#fetchImpl ?? globalThis.fetch;
      const response = await fetchImpl(verifyUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      const errorCodes = Array.isArray(data['error-codes']) ? data['error-codes'] : [];
      const success = response.ok && data.success === true;

      if (!success) {
        return {
          success: false,
          errorCode: errorCodes[0] ?? `http-${response.status}`,
          hostname: data.hostname ?? null,
          action: data.action ?? null,
        };
      }

      if (action && data.action && data.action !== action) {
        return {
          success: false,
          errorCode: 'action-mismatch',
          hostname: data.hostname ?? null,
          action: data.action ?? null,
        };
      }

      if (hostnames.length && !hostnames.includes(String(data.hostname ?? '').toLowerCase())) {
        return {
          success: false,
          errorCode: 'hostname-mismatch',
          hostname: data.hostname ?? null,
          action: data.action ?? null,
        };
      }

      return {
        success: true,
        errorCode: null,
        hostname: data.hostname ?? null,
        action: data.action ?? null,
      };
    } catch (error) {
      const reason = error?.name === 'AbortError' ? 'timeout' : 'unreachable';
      logEvent('warn', 'security.turnstile.failed', {
        reason,
        error: error?.message,
        action,
        hostnames,
      });
      metricsRegistry.counter('security_turnstile_total', { outcome: 'failed', reason });
      return {
        success: false,
        errorCode: error?.name === 'AbortError' ? 'timeout' : 'unreachable',
        hostname: null,
        action: null,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  #idempotencyKey() {
    try {
      return require('crypto').randomUUID();
    } catch {
      return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    }
  }
}

module.exports = { TurnstileService, turnstileService: new TurnstileService() };
