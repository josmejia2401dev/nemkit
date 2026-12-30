'use strict';

const { resolveClientIp: resolveFromRequest, forwardedChain } = require('../../../../packages/core/security/ip');

/**
 * Resuelve la IP real del cliente con el resolvedor transversal de
 * `security/ip`: prioriza las cabeceras del borde (`CF-Connecting-IP`) y cae a
 * `X-Forwarded-For`, porque la API siempre vive detrás de un proxy.
 *
 * @param {import('express').Request} req
 * @returns {string|null}
 */
function resolveClientIp(req) {
  return resolveFromRequest(req);
}

module.exports = { resolveClientIp, forwardedChain };
