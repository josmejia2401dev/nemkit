'use strict';

const { mongoose, applyPlatformSchema } = require('../../internal');
const {
  EXCEPTION_KINDS,
  BLOCK_STATUS,
  BLOCK_STATUSES,
} = require('../security.constants');

/**
 * Excepción de soporte: un correo, dominio, IP o rango que puede registrarse
 * aunque una regla lo bloquee. No borra la regla original; solo la anula para
 * el caso puntual y con vencimiento opcional.
 */
const SecurityExceptionSchema = applyPlatformSchema({
  kind: { type: String, enum: EXCEPTION_KINDS, required: true, index: true },
  value: { type: String, required: true, trim: true, maxlength: 254, index: true },
  status: { type: String, enum: BLOCK_STATUSES, default: BLOCK_STATUS.ACTIVE, index: true },
  expiresAt: { type: Date, default: null },
  notes: { type: String, trim: true, default: '', maxlength: 300 },
});

SecurityExceptionSchema.index(
  { kind: 1, value: 1 },
  {
    unique: true,
    partialFilterExpression: { recordStatus: 'active' },
  },
);
SecurityExceptionSchema.index({ createdAt: -1 });

module.exports = mongoose.model(
  'foundation_security_exceptions',
  SecurityExceptionSchema,
  'foundation_security_exceptions',
);
