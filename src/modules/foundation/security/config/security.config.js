'use strict';

const { getEnv, getLogger } = require('../../context');
const { DEFAULT_ALLOWED_COUNTRIES } = require('../security-country/security-country.defaults');
const { toList, toPositiveInt } = require('../shared/security.utils');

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
 * Configuración del motor de seguridad de autenticación (registro e inicio de
 * sesión).
 *
 * La capa siempre está activa y Turnstile siempre se exige: no hay
 * interruptores. La lista de países permitidos vive en la base
 * (`foundation_security_countries`) y se administra desde el panel.
 */
function getSecurityConfig() {
  return {
    turnstile: {
      secret: String(read('TURNSTILE_SECRET_KEY', '')).trim(),
      action: String(read('TURNSTILE_ACTION', 'register')).trim() || 'register',
      hostnames: toList(read('TURNSTILE_HOSTNAMES', '')).map((host) => host.toLowerCase()),
      timeoutMs: toPositiveInt(read('TURNSTILE_TIMEOUT_MS', 3000), 3000),
    },
    allowedCountries: new Set(DEFAULT_ALLOWED_COUNTRIES),
  };
}

/**
 * Falla al arrancar si el captcha no está configurado: sin Turnstile no hay
 * registro ni inicio de sesión, porque es parte obligatoria del flujo.
 */
function assertTurnstileConfigured() {
  const config = getSecurityConfig();
  if (!config.turnstile.secret) {
    throw new Error(
      'TURNSTILE_SECRET_KEY es obligatorio: el registro y el inicio de sesión no pueden funcionar sin captcha.',
    );
  }
  return config;
}

/**
 * Resolución efectiva: configuración del código + países permitidos de la base.
 *
 * Se cachea 30 s porque corre en cada intento de autenticación. Cualquier escritura
 * del panel llama a `invalidateSecurityConfig()`. Si la base falla se mantiene
 * la lista por defecto (CO): la autenticación nunca depende del panel.
 */
const CACHE_TTL_MS = 30 * 1000;
const FAILURE_TTL_MS = 5 * 1000;
let effectiveCache = { value: null, expiresAt: 0 };
let warnedConfigFailureAt = 0;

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
  let allowedCountries = base.allowedCountries;
  let failure = false;

  try {
    // Require diferido: evita cargar modelos si el proyecto no usa el panel.
    const { SecurityCountryRepository } = require('../security-country/security-country.repository');
    const countryDocs = await new SecurityCountryRepository().activeCodes();
    allowedCountries = new Set(countryDocs);
  } catch (error) {
    failure = true;
    if (now - warnedConfigFailureAt > 5 * 60 * 1000) {
      warnedConfigFailureAt = now;
      try {
        getLogger().warn('Allowed countries could not be loaded; using defaults', {
          error: error?.message,
        });
      } catch { /* logger no disponible */ }
    }
  }

  const value = { ...base, allowedCountries };
  effectiveCache = {
    value,
    expiresAt: now + (failure ? FAILURE_TTL_MS : CACHE_TTL_MS),
  };
  return value;
}

/** Invalida la caché tras un cambio de países en el panel. */
function invalidateSecurityConfig() {
  effectiveCache = { value: null, expiresAt: 0 };
}

module.exports = {
  getSecurityConfig,
  getEffectiveSecurityConfig,
  assertTurnstileConfigured,
  invalidateSecurityConfig,
  read,
};
