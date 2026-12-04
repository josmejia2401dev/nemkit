'use strict';

const { getEnv, getLogger } = require('../context');
const { DEFAULT_ALLOWED_COUNTRIES } = require('./security.defaults');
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
 * Configuración base del motor de seguridad de registro.
 *
 * La lista de países permitidos vive en la base (`foundation_security_countries`)
 * y se administra desde el panel. El entorno solo define captcha, límites y
 * retención; nunca decide qué países pueden registrarse.
 */
function getSecurityConfig() {
  const turnstileSecret = String(read('TURNSTILE_SECRET_KEY', '')).trim();
  const captchaRequired = toBoolean(
    read('SECURITY_CAPTCHA_REQUIRED', undefined),
    Boolean(turnstileSecret),
  );

  return {
    enabled: toBoolean(read('SECURITY_REGISTRATION_ENABLED', true), true),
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
    allowedCountries: new Set(DEFAULT_ALLOWED_COUNTRIES),
  };
}

/**
 * Resolución efectiva: defaults del código + sobrescrituras del panel + países
 * permitidos de la base.
 *
 * Se cachea 30 s porque corre en cada intento de registro. Cualquier escritura
 * del panel llama a `invalidateSecurityConfig()` para que el cambio se vea de
 * inmediato. Si la base falla se mantiene la lista por defecto (CO): el registro
 * nunca depende de que el panel esté disponible.
 */
const CACHE_TTL_MS = 30 * 1000;
const FAILURE_TTL_MS = 5 * 1000;
let effectiveCache = { value: null, expiresAt: 0 };
let warnedConfigFailureAt = 0;

function mergeConfig(base, overrides = {}, allowedCountries = base.allowedCountries) {
  const rateLimit = overrides.rateLimit ?? {};
  const wantedCaptcha = overrides.captchaRequired ?? base.captchaRequired;
  // La lista de la base manda tal cual (incluso vacía: el admin decidió no
  // permitir ningún país). Solo se usa el default si la lectura falló.
  const countries = allowedCountries instanceof Set
    ? allowedCountries
    : base.allowedCountries;

  return {
    ...base,
    enabled: overrides.registrationEnabled ?? base.enabled,
    // Sin secreto el captcha no puede verificarse: se mantiene apagado aunque
    // el panel lo intente activar, para no bloquear todos los registros.
    captchaRequired: Boolean(wantedCaptcha) && Boolean(base.turnstile.secret),
    rateLimit: {
      ip: rateLimit.ip ?? base.rateLimit.ip,
      email: rateLimit.email ?? base.rateLimit.email,
      subnet: rateLimit.subnet ?? base.rateLimit.subnet,
      windowMs: rateLimit.windowMs ?? base.rateLimit.windowMs,
    },
    auditRetentionDays: overrides.auditRetentionDays ?? base.auditRetentionDays,
    allowedCountries: countries,
  };
}

/**
 * @param {{fresh?: boolean}} [options]
 * @returns {Promise<Object>} configuración efectiva del motor
 */
async function getEffectiveSecurityConfig(options = {}) {
  const now = Date.now();
  if (!options.fresh && effectiveCache.value && effectiveCache.expiresAt > now) {
    return effectiveCache.value;
  }

  const base = getSecurityConfig();
  let overrides = {};
  let allowedCountries = base.allowedCountries;
  let failure = false;

  try {
    // Require diferido: evita cargar modelos si el proyecto no usa el panel.
    const { SecuritySettingsRepository } = require('./security-settings/security-settings.repository');
    const { SecurityCountryRepository } = require('./security-country/security-country.repository');
    const [settings, countryDocs] = await Promise.all([
      new SecuritySettingsRepository().findByKey('global'),
      new SecurityCountryRepository().activeCodes(),
    ]);
    overrides = settings?.overrides ?? {};
    allowedCountries = new Set(countryDocs);
  } catch (error) {
    failure = true;
    if (now - warnedConfigFailureAt > 5 * 60 * 1000) {
      warnedConfigFailureAt = now;
      try {
        getLogger().warn('Security settings could not be loaded; using default allowed countries', {
          error: error?.message,
        });
      } catch { /* logger no disponible */ }
    }
  }

  const value = mergeConfig(base, overrides, allowedCountries);
  effectiveCache = {
    value,
    expiresAt: now + (failure ? FAILURE_TTL_MS : CACHE_TTL_MS),
  };
  return value;
}

/** Invalida la caché tras un cambio del panel (settings o países). */
function invalidateSecurityConfig() {
  effectiveCache = { value: null, expiresAt: 0 };
}

module.exports = {
  getSecurityConfig,
  getEffectiveSecurityConfig,
  invalidateSecurityConfig,
  mergeConfig,
  read,
};
