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
 * Solo confía en cabeceras de proxy cuando el proyecto lo declara explícitamente
 * (`SECURITY_TRUST_EDGE_HEADERS` para Cloudflare o `SECURITY_TRUST_PROXY` para
 * Tailscale/Render). Sin esa configuración usa la IP de Express, que nunca puede
 * ser falseada por el cliente.
 *
 * En una cadena de proxies el cliente solo controla el extremo izquierdo, así
 * que se recorre de derecha a izquierda y se toma el primer salto público: los
 * saltos privados son infraestructura (Docker, loopback) y los públicos que
 * aparezcan a la izquierda pudieron ser inyectados por el cliente.
 */
function resolveClientIp(req) {
  const config = getSecurityConfig();

  if (config.trustEdgeHeaders) {
    const cfIp = normalizeIp(req.headers['cf-connecting-ip']);
    if (isPublicIp(cfIp)) return cfIp;
  }

  if (config.trustProxy) {
    const chain = forwardedChain(req.headers['x-forwarded-for']);
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      const ip = normalizeIp(chain[index]);
      if (isPublicIp(ip)) return ip;
    }
  }

  return normalizeIp(req.ip) ?? normalizeIp(req.socket?.remoteAddress);
}

/** País informado por el borde (Cloudflare/Vercel) cuando se confía en él. */
function resolveCountryFromHeaders(req) {
  const config = getSecurityConfig();
  if (!config.trustEdgeHeaders) return null;

  const raw = req.headers['cf-ipcountry']
    ?? req.headers['x-vercel-ip-country']
    ?? req.headers['x-country-code']
    ?? '';
  const country = String(raw).trim().toUpperCase();
  return /^[A-Z]{2}$/.test(country) ? country : null;
}

module.exports = { resolveClientIp, resolveCountryFromHeaders, forwardedChain };
