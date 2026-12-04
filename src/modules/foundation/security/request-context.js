'use strict';

const { getSecurityConfig } = require('./security.config');
const { resolveClientIp: resolveFromRequest, forwardedChain } = require('../../security/ip');

/**
 * Resuelve la IP real del cliente.
 *
 * Delega en el resolvedor transversal de `security/ip`, que prioriza las
 * cabeceras de borde (`CF-Connecting-IP`) porque Render sirve la API detrás de
 * Cloudflare y el último salto de `X-Forwarded-For` es la IP del borde, no la
 * del cliente. Solo se confía en cabeceras cuando el proyecto lo declara con
 * `SECURITY_TRUST_PROXY`; sin eso se usa la IP del socket, que no se puede
 * falsear.
 *
 * @param {import('express').Request} req
 * @returns {string|null}
 */
function resolveClientIp(req) {
  const config = getSecurityConfig();
  return resolveFromRequest(req, { trustProxy: config.trustProxy });
}

module.exports = { resolveClientIp, forwardedChain };
