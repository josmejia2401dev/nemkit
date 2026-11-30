'use strict';

const { getSecurityConfig } = require('./security.config');
const { normalizeIp } = require('./security.utils');

/** Primer valor de X-Forwarded-For. */
function firstForwardedFor(header) {
  if (typeof header !== 'string') return null;
  return header.split(',')[0]?.trim() || null;
}

/**
 * Resuelve la IP real del cliente.
 *
 * Solo confía en cabeceras de proxy cuando el proyecto lo declara explícitamente
 * (`SECURITY_TRUST_EDGE_HEADERS` para Cloudflare o `SECURITY_TRUST_PROXY` para
 * Render/otros proxies). Sin esa configuración usa la IP de Express, que nunca
 * puede ser falseada por el cliente.
 */
function resolveClientIp(req) {
  const config = getSecurityConfig();

  if (config.trustEdgeHeaders) {
    const cfIp = normalizeIp(req.headers['cf-connecting-ip']);
    if (cfIp) return cfIp;
  }

  if (config.trustProxy) {
    const realIp = normalizeIp(req.headers['x-real-ip']);
    if (realIp) return realIp;
    const forwarded = normalizeIp(firstForwardedFor(req.headers['x-forwarded-for']));
    if (forwarded) return forwarded;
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

module.exports = { resolveClientIp, resolveCountryFromHeaders };
