'use strict';

const { mongoose, applyPlatformSchema, RECORD_STATUS } = require('../../internal');
const {
  COUNTRY_ACTIONS,
  BLOCK_STATUS,
  BLOCK_STATUSES,
  GEO_MODE,
} = require('../security.constants');

/**
 * Regla explícita por país. Permite lista blanca (Colombia permitida) o lista
 * negra (un país bloqueado) sin apagar la geocerca completa, con expiración
 * opcional para bloqueos temporales.
 */
const SecurityCountrySchema = applyPlatformSchema({
  code: { type: String, required: true, trim: true, uppercase: true, maxlength: 2 },
  name: { type: String, trim: true, default: '', maxlength: 120 },
  action: { type: String, enum: COUNTRY_ACTIONS, required: true, default: 'allow', index: true },
  status: { type: String, enum: BLOCK_STATUSES, default: BLOCK_STATUS.ACTIVE, index: true },
  expiresAt: { type: Date, default: null },
  notes: { type: String, trim: true, default: '', maxlength: 300 },
  source: { type: String, trim: true, default: 'manual', maxlength: 16 },
});

// Un solo registro vigente por país.
SecurityCountrySchema.index(
  { code: 1 },
  {
    unique: true,
    partialFilterExpression: { recordStatus: RECORD_STATUS.ACTIVE },
  },
);
SecurityCountrySchema.index({ status: 1, action: 1 });
SecurityCountrySchema.index({ createdAt: -1 });

module.exports = mongoose.model(
  'foundation_security_countries',
  SecurityCountrySchema,
  'foundation_security_countries',
);
