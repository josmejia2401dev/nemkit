'use strict';

const { resolveClientIp } = require('./security/shared/request-context');

/** Ruta de la petición sin query string, para la auditoría de seguridad. */
function requestPath(req) {
  return String(req.originalUrl ?? req.path ?? '').split('?')[0] || undefined;
}

/** Campos de geolocalización que el cliente declara en el body. */
function telemetryFrom(payload) {
  return {
    country: payload.country,
    countrySource: payload.countrySource,
    region: payload.region,
    locale: payload.locale,
    timezone: payload.timezone,
  };
}

/** Datos técnicos de la petición para sesiones, correos y auditoría. */
function deviceInfo(req) {
  return {
    ip: resolveClientIp(req),
    requestId: req.requestId ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string'
      ? req.headers['user-agent'].slice(0, 512)
      : null,
    audience: req.headers['x-audience'] === 'app' ? 'app' : 'web',
  };
}

/** Objeto de intento que espera `assertAllowed` en registro, login y reset. */
function attemptContext(deviceInfo, {
  email = null,
  requestPath: path,
  eventType,
  telemetry = deviceInfo,
  turnstileToken = deviceInfo?.turnstileToken,
} = {}) {
  return {
    email,
    ip: deviceInfo?.ip ?? null,
    userAgent: deviceInfo?.userAgent ?? null,
    turnstileToken,
    country: telemetry?.country,
    countrySource: telemetry?.countrySource,
    region: telemetry?.region,
    locale: telemetry?.locale,
    timezone: telemetry?.timezone,
    requestPath: path ?? deviceInfo?.requestPath,
    eventType,
  };
}

module.exports = { requestPath, telemetryFrom, deviceInfo, attemptContext };
