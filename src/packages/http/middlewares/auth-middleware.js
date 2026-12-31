'use strict';

const { RequestContext } = require('../../core/observability/request-context');

/**
 * @module security/auth-middleware
 *
 * Middleware de autenticación JWT.
 * Extrae el token, verifica firma, checa blacklist e inyecta req.user.
 */

// ═══════════════════════════════════════════════════════
// TOKEN EXTRACTION
// ═══════════════════════════════════════════════════════

const extractBearerToken = (req) => {
  const header = req.headers['authorization'];
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim();
};

// ═══════════════════════════════════════════════════════
// RESPONSE HELPER
// ═══════════════════════════════════════════════════════

const authError = (res, statusCode, message, requestId, codes = {}) => {
  if (res.locals) {
    res.locals.errorCode = codes.errorCode ?? null;
    res.locals.reason = codes.reason ?? null;
    res.locals.errorType = 'Auth Error';
  }
  return res.status(statusCode).json({
    success: false,
    error: 'Auth Error',
    message,
    metadata: { requestId },
  });
};

// ═══════════════════════════════════════════════════════
// AUTH MIDDLEWARE
// ═══════════════════════════════════════════════════════

/**
 * Crea middleware de autenticación JWT.
 *
 * @param {Object} options
 * @param {import('./jwt-manager').JwtManager} options.jwtManager
 * @param {Function} [options.isBlacklisted] — async (jti) => boolean
 * @param {Object} [options.logger]
 * @returns {Function} Express middleware — inyecta req.user
 */
const createAuthMiddleware = ({ jwtManager, isBlacklisted, logger }) => {
  return async (req, res, next) => {
    const requestId = req.requestId ?? null;
    const log = logger?.child?.({ requestId }) ?? null;
    const emit = (level, event, meta = {}) => {
      if (!log) return;
      if (typeof log.event === 'function') log.event(level, event, meta);
      else log[level]?.(event, { event, ...meta });
    };

    try {
      // 1. Extraer token
      const token = extractBearerToken(req);
      if (!token) {
        emit('warn', 'auth.token.failed', { requestId, reason: 'missing_token', errorCode: 'AUTH_TOKEN_MISSING' });
        return authError(res, 401, 'Access token required', requestId, {
          errorCode: 'AUTH_TOKEN_MISSING', reason: 'missing_token',
        });
      }

      // 2. Verificar firma y expiración
      let payload;
      try {
        payload = jwtManager.verifyAccessToken(token);
      } catch (err) {
        if (err.name === 'TokenExpiredError') {
          emit('warn', 'auth.token.failed', { requestId, reason: 'expired_token', errorCode: 'TOKEN_EXPIRED' });
          return authError(res, 401, 'Token expired', requestId, {
            errorCode: 'TOKEN_EXPIRED', reason: 'expired_token',
          });
        }
        emit('warn', 'auth.token.failed', { requestId, reason: 'invalid_token', errorCode: 'INVALID_TOKEN' });
        return authError(res, 401, 'Invalid token', requestId, {
          errorCode: 'INVALID_TOKEN', reason: 'invalid_token',
        });
      }

      // 3. Verificar JTI
      if (!payload.jti) {
        emit('warn', 'auth.token.failed', { requestId, reason: 'missing_jti', errorCode: 'INVALID_TOKEN' });
        return authError(res, 401, 'Invalid token (missing jti)', requestId, {
          errorCode: 'INVALID_TOKEN', reason: 'missing_jti',
        });
      }

      // 4. Blacklist check
      if (isBlacklisted) {
        const revoked = await isBlacklisted(payload.jti);
        if (revoked) {
          emit('warn', 'auth.token.failed', { requestId, reason: 'revoked_token', errorCode: 'TOKEN_REVOKED' });
          return authError(res, 401, 'Token revoked', requestId, {
            errorCode: 'TOKEN_REVOKED', reason: 'revoked_token',
          });
        }
      }

      // 5. Inyectar usuario en request (directo del payload)
      req.user = {
        id: payload.id,
        email: payload.email,
        fullName: payload.fullName,
        tenantId: payload.tenantId ?? null,
        employeeId: payload.employeeId ?? null,
        businessType: payload.businessType ?? null,
        roleIds: payload.roleIds ?? [],
        permissions: payload.permissions ?? [],
        roles: payload.roles ?? [],
        jti: payload.jti,
        exp: payload.exp,
      };

      // 6. Propagar a RequestContext
      RequestContext.setUserId(req.user.id);
      const actorType = req.user.type === 'employee'
        ? 'employee'
        : (req.user.roles ?? []).includes('SUPERADMIN') ? 'superadmin' : 'company';
      RequestContext.setActor({
        type: actorType,
        id: payload.id,
        companyId: payload.userId ?? (actorType === 'company' ? payload.id : null),
        employeeId: payload.employeeId ?? (actorType === 'employee' ? payload.id : null),
      });
      if (req.user.tenantId != null) RequestContext.setTenantId(req.user.tenantId);

      return next();
    } catch (err) {
      emit('error', 'auth.token.failed', { requestId, reason: 'internal_error', error: err.message });
      return authError(res, 500, 'Internal authentication error', requestId, {
        errorCode: 'AUTH_ERROR', reason: 'internal_error',
      });
    }
  };
};

module.exports = { createAuthMiddleware, extractBearerToken };
