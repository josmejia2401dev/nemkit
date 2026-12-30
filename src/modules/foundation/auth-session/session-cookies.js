'use strict';

const crypto = require('crypto');
const { HttpError } = require('../internal');
const { getEnv } = require('../context');
const { toBoolean } = require('../security/shared/security.utils');

const DEFAULT_REFRESH_COOKIE_NAME = 'nk_refresh';
const DEFAULT_CSRF_COOKIE_NAME = 'nk_csrf';
const DEFAULT_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const VALID_SAME_SITE = new Set(['lax', 'strict', 'none']);

function readEnvSafe() {
  try {
    return getEnv() ?? {};
  } catch {
    return {};
  }
}

function hasValue(value) {
  return value !== undefined && value !== null && String(value).trim() !== '';
}

function readString(env, name, fallback = '') {
  if (hasValue(env[name])) return String(env[name]).trim();
  if (hasValue(process.env[name])) return String(process.env[name]).trim();
  return fallback;
}

function readRaw(env, name) {
  if (hasValue(env[name])) return env[name];
  if (hasValue(process.env[name])) return process.env[name];
  return undefined;
}

/**
 * Parsea una cookie del header `Cookie` sin dependencias externas.
 *
 * @param {import('express').Request} req
 * @param {string} name
 * @returns {string|null}
 */
function readCookie(req, name) {
  if (!name) return null;
  const header = req?.headers?.cookie;
  if (typeof header !== 'string' || !header) return null;

  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    if (key !== name) continue;
    const rawValue = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

/**
 * Configuración efectiva de las cookies de sesión. Las variables vacías caen a
 * los valores seguros según `NODE_ENV`.
 */
function getSessionCookieConfig() {
  const env = readEnvSafe();
  const nodeEnv = readString(env, 'NODE_ENV', 'development').toLowerCase();
  const isProduction = nodeEnv === 'production';

  const refreshCookieName = readString(env, 'AUTH_COOKIE_NAME', DEFAULT_REFRESH_COOKIE_NAME)
    || DEFAULT_REFRESH_COOKIE_NAME;
  const csrfCookieName = readString(env, 'AUTH_CSRF_COOKIE_NAME', DEFAULT_CSRF_COOKIE_NAME)
    || DEFAULT_CSRF_COOKIE_NAME;

  const sameSiteRaw = readString(env, 'AUTH_COOKIE_SAMESITE', '').toLowerCase();
  const sameSite = VALID_SAME_SITE.has(sameSiteRaw)
    ? sameSiteRaw
    : (isProduction ? 'none' : 'lax');

  const secureRaw = readRaw(env, 'AUTH_COOKIE_SECURE');
  const secure = secureRaw === undefined ? isProduction : toBoolean(secureRaw, isProduction);

  const domain = readString(env, 'AUTH_COOKIE_DOMAIN', '');
  const path = readString(env, 'AUTH_COOKIE_PATH', '/') || '/';

  const maxAgeRaw = readRaw(env, 'AUTH_COOKIE_MAX_AGE_MS');
  const parsedMaxAge = Number(maxAgeRaw);
  const maxAge = Number.isFinite(parsedMaxAge) && parsedMaxAge > 0
    ? Math.floor(parsedMaxAge)
    : DEFAULT_COOKIE_MAX_AGE_MS;

  return {
    refreshCookieName,
    csrfCookieName,
    name: refreshCookieName,
    csrfName: csrfCookieName,
    sameSite,
    secure,
    domain,
    path,
    maxAge,
    maxAgeMs: maxAge,
  };
}

function baseCookieOptions(config) {
  const options = {
    secure: config.secure,
    sameSite: config.sameSite,
    path: config.path,
    maxAge: config.maxAge,
  };
  if (config.domain) options.domain = config.domain;
  return options;
}

/**
 * Coloca la cookie HttpOnly del refresh token y la cookie CSRF legible por JS.
 *
 * @param {import('express').Response} res
 * @param {{ refreshToken: string, csrfToken?: string }} input
 * @returns {{ csrfToken: string, refreshCookieName: string, csrfCookieName: string }}
 */
function setSessionCookies(res, { refreshToken, csrfToken } = {}) {
  const config = getSessionCookieConfig();
  const token = csrfToken || crypto.randomBytes(24).toString('hex');
  const options = baseCookieOptions(config);

  if (refreshToken) {
    res.cookie(config.refreshCookieName, refreshToken, {
      ...options,
      httpOnly: true,
    });
  }
  res.cookie(config.csrfCookieName, token, {
    ...options,
    httpOnly: false,
  });

  return {
    csrfToken: token,
    refreshCookieName: config.refreshCookieName,
    csrfCookieName: config.csrfCookieName,
  };
}

/** Limpia ambas cookies con los mismos atributos de alcance. */
function clearSessionCookies(res) {
  const config = getSessionCookieConfig();
  const options = baseCookieOptions(config);
  delete options.maxAge;

  const refreshOptions = { ...options, httpOnly: true };
  const csrfOptions = { ...options, httpOnly: false };

  if (typeof res.clearCookie === 'function') {
    res.clearCookie(config.refreshCookieName, refreshOptions);
    res.clearCookie(config.csrfCookieName, csrfOptions);
  } else {
    res.cookie(config.refreshCookieName, '', { ...refreshOptions, maxAge: 0 });
    res.cookie(config.csrfCookieName, '', { ...csrfOptions, maxAge: 0 });
  }

  return {
    refreshCookieName: config.refreshCookieName,
    csrfCookieName: config.csrfCookieName,
  };
}

/**
 * Lee el refresh token del body (compatibilidad) o de la cookie HttpOnly.
 *
 * @param {import('express').Request} req
 * @returns {string|null}
 */
function readRefreshToken(req) {
  const bodyToken = req?.body?.refreshToken;
  if (typeof bodyToken === 'string' && bodyToken.trim()) return bodyToken.trim();
  const config = getSessionCookieConfig();
  return readCookie(req, config.refreshCookieName);
}

function csrfError() {
  return new HttpError(403, 'Invalid CSRF token', { code: 'CSRF_INVALID' });
}

/**
 * Exige el header `X-CSRF-Token` igual a la cookie CSRF cuando la petición se
 * autenticó con la cookie de refresh.
 *
 * @param {import('express').Request} req
 * @param {{ usedCookie?: boolean }} [options]
 */
function assertCsrf(req, { usedCookie = false } = {}) {
  if (!usedCookie) return true;

  const config = getSessionCookieConfig();
  const cookieToken = readCookie(req, config.csrfCookieName);
  const rawHeader = req?.headers?.['x-csrf-token'];
  const headerToken = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;

  if (!cookieToken || typeof headerToken !== 'string' || !headerToken) {
    throw csrfError();
  }

  const expected = crypto.createHash('sha256').update(String(cookieToken)).digest();
  const received = crypto.createHash('sha256').update(String(headerToken)).digest();
  if (!crypto.timingSafeEqual(expected, received)) {
    throw csrfError();
  }
  return true;
}

module.exports = {
  DEFAULT_REFRESH_COOKIE_NAME,
  DEFAULT_CSRF_COOKIE_NAME,
  DEFAULT_COOKIE_MAX_AGE_MS,
  readCookie,
  getSessionCookieConfig,
  setSessionCookies,
  clearSessionCookies,
  readRefreshToken,
  assertCsrf,
};
