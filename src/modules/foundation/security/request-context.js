'use strict';

const { getSecurityConfig } = require('./security.config');
const { normalizeIp, isPublicIp } = require('./security.utils');

/** Divide `X-Forwarded-For` en saltos, sin entradas vacías. */
function forwardedChain(header) {
  if (typeof header !== 'string') return [];
  return header
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

/**
 * Resuelve la IP real del cliente.
 *
 * Solo confía en `X-Forwarded-For` cuando el proyecto lo declara explícitamente
 * con `SECURITY_TRUST_PROXY` (Render/Tailscale). Sin esa configuración usa la IP
 * de Express, que nunca puede ser falseada por el cliente.
 *
 * En una cadena de proxies el cliente solo controla el extremo izquierdo, así
 * que se recorre de derecha a izquierda y se toma el primer salto público: los
 * saltos privados son infraestructura (Docker, loopback) y los públicos que
 * aparezcan a la izquierda pudieron ser inyectados por el cliente.
 */
function resolveClientIp(req) {
  const config = getSecurityConfig();

  if (config.trustProxy) {
    const chain = forwardedChain(req.headers['x-forwarded-for']);
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      const ip = normalizeIp(chain[index]);
      if (isPublicIp(ip)) return ip;
    }
  }

  return normalizeIp(req.ip) ?? normalizeIp(req.socket?.remoteAddress);
}

module.exports = { resolveClientIp, forwardedChain };
