'use strict';

const { mongoose, applyPlatformSchema } = require('../internal');

/**
 * Bitácora de cambios del panel de seguridad. Guarda el antes/después como
 * JSON recortado: alcanza para reconstruir qué cambió y quién lo hizo.
 */
const SecurityAdminLogSchema = applyPlatformSchema({
  actorId: { type: Number, required: true, index: true },
  action: { type: String, required: true, trim: true, maxlength: 64, index: true },
  entity: { type: String, required: true, trim: true, maxlength: 48, index: true },
  entityId: { type: Number, default: null, index: true },
  before: { type: String, default: null, maxlength: 4000 },
  after: { type: String, default: null, maxlength: 4000 },
  ip: { type: String, default: null, maxlength: 64 },
  userAgent: { type: String, default: null, maxlength: 512 },
});

SecurityAdminLogSchema.index({ createdAt: -1 });
SecurityAdminLogSchema.index({ entity: 1, entityId: 1, createdAt: -1 });

module.exports = mongoose.model(
  'foundation_security_admin_log',
  SecurityAdminLogSchema,
  'foundation_security_admin_log',
);
