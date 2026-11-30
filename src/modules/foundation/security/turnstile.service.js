'use strict';

const { getLogger } = require('../context');

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/**
 * Verificación server-side de Cloudflare Turnstile.
 *
 * Política: fail closed. Si Cloudflare no responde dentro del timeout, el
 * registro se rechaza; nunca se asume que el usuario es humano.
 */
class TurnstileService {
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

    try {
      const response = await fetch(SITEVERIFY_URL, {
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
      try {
        getLogger().warn('Turnstile verification failed', {
          error: error?.name === 'AbortError' ? 'timeout' : error?.message,
        });
      } catch { /* logger no disponible */ }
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
