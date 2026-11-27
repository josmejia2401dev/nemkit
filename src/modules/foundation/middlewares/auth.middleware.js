'use strict';

const { createAuthMiddleware, extractBearerToken } = require('../internal');
const { getLogger, getJwtManager } = require('../context');
const { tokensService } = require('../tokens/tokens.service');

let authenticateToken = null;

function getAuthenticateToken() {
  if (!authenticateToken) {
    authenticateToken = createAuthMiddleware({
      jwtManager: getJwtManager(),
      logger: getLogger(),
      isBlacklisted: (jti) => tokensService.isSessionRevoked(jti),
    });
  }
  return authenticateToken;
}

/**
 * nemkit valida el token, pero su req.user omite claims propios del dominio.
 * Los recuperamos del mismo JWT ya validado para que los guards distingan
 * sesiones de empleados y resuelvan la empresa asociada.
 */
const authenticate = (req, res, next) => getAuthenticateToken()(req, res, (error) => {
  if (error) return next(error);

  try {
    const token = extractBearerToken(req);
    const claims = getJwtManager().verifyAccessToken(token);

    req.user = {
      ...req.user,
      type: claims.type ?? null,
      userId: claims.userId ?? null,
      employeeId: claims.employeeId ?? null,
      businessType: claims.businessType ?? null,
    };

    return next();
  } catch (verificationError) {
    return next(verificationError);
  }
});

module.exports = { authenticate, getAuthenticateToken };
