'use strict';

const { securityAdminLogService } = require('./security-admin-log/security-admin-log.service');

/** Valida `req.body` con un schema y responde 400 si falla. */
function payload(schema, req, res) {
  const result = schema.check(req.body ?? {}, req);
  if (result.errorResponse) {
    res.status(400).json(result.errorResponse);
    return null;
  }
  return result.sanitized;
}

/** Registra una acción del panel sin poder romper la operación original. */
function recordSecurityAction(req, data) {
  return securityAdminLogService.record({
    actorId: req.user?.id ?? null,
    actorEmail: req.user?.email ?? null,
    actorName: req.user?.fullName ?? null,
    ip: req.ip ?? null,
    userAgent: req.headers?.['user-agent'] ?? null,
    ...data,
  });
}

module.exports = { payload, recordSecurityAction };
