'use strict';

const { getEnv } = require('../context');
const { toBoolean, toList, toPositiveInt } = require('./security.utils');

/**
 * Lee una variable desde el env inyectado por el proyecto y cae a process.env.
 * Así la librería sigue funcionando si el proyecto aún no declara la variable
 * en su schema de `loadEnv`.
 */
function read(name, fallback = undefined) {
  let env = {};
  try { env = getEnv(); } catch { env = {}; }
  const value = env[name] ?? process.env[name];
  return value === undefined || value === null || value === '' ? fallback : value;
}

/**
 * Configuración efectiva del motor de seguridad de registro.
 * Todos los defaults son seguros para desarrollo: las listas y el captcha solo
 * actúan cuando se configuran explícitamente.
 */
function getSecurityConfig() {
  const allowedCountries = toList(read('SECURITY_ALLOWED_COUNTRIES', ''))
    .map((country) => country.toUpperCase())
    .filter((country) => /^[A-Z]{2}$/.test(country));
  const turnstileSecret = String(read('TURNSTILE_SECRET_KEY', '')).trim();
  const captchaRequired = toBoolean(
    read('SECURITY_CAPTCHA_REQUIRED', undefined),
    Boolean(turnstileSecret),
  );

  return {
    enabled: toBoolean(read('SECURITY_REGISTRATION_ENABLED', true), true),
    trustEdgeHeaders: toBoolean(read('SECURITY_TRUST_EDGE_HEADERS', false), false),
    trustProxy: toBoolean(read('SECURITY_TRUST_PROXY', false), false),
    geoEnabled: toBoolean(
      read('SECURITY_GEOIP_ENABLED', undefined),
      allowedCountries.length > 0,
    ),
    allowedCountries,
    geoUnknownAction: String(read('SECURITY_GEO_UNKNOWN_ACTION', 'reject')).toLowerCase() === 'allow'
      ? 'allow'
      : 'reject',
    captchaRequired,
    turnstile: {
      secret: turnstileSecret,
      action: String(read('TURNSTILE_ACTION', 'register')).trim() || 'register',
      hostnames: toList(read('TURNSTILE_HOSTNAMES', '')).map((host) => host.toLowerCase()),
      timeoutMs: toPositiveInt(read('TURNSTILE_TIMEOUT_MS', 3000), 3000),
    },
    rateLimit: {
      ip: toPositiveInt(read('SECURITY_RATE_LIMIT_REGISTER_IP', 5), 5),
      email: toPositiveInt(read('SECURITY_RATE_LIMIT_REGISTER_EMAIL', 3), 3),
      subnet: toPositiveInt(read('SECURITY_RATE_LIMIT_REGISTER_SUBNET', 20), 20),
      windowMs: toPositiveInt(read('SECURITY_RATE_LIMIT_WINDOW_MS', 60 * 60 * 1000), 60 * 60 * 1000),
    },
    auditRetentionDays: toPositiveInt(read('SECURITY_AUDIT_RETENTION_DAYS', 180), 180),
  };
}

module.exports = { getSecurityConfig, read };
