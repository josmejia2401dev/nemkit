'use strict';

const { mongoose, applyPlatformSchema, RECORD_STATUS } = require('../../internal');
const { BLOCK_STATUS, BLOCK_STATUSES } = require('../security.constants');

/**
 * Lista blanca de países permitidos para registrarse.
 *
 * Solo existe una entrada por país: si está activa, el país puede registrarse;
 * si no está en la lista o está inactiva, se rechaza. No hay acción de bloqueo:
 * lo que no se permite, se deniega.
 */
const SecurityCountrySchema = applyPlatformSchema({
  code: { type: String, required: true, trim: true, uppercase: true, maxlength: 2 },
  name: { type: String, trim: true, default: '', maxlength: 120 },
  status: { type: String, enum: BLOCK_STATUSES, default: BLOCK_STATUS.ACTIVE, index: true },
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
SecurityCountrySchema.index({ status: 1 });
SecurityCountrySchema.index({ createdAt: -1 });

module.exports = mongoose.model(
  'foundation_security_countries',
  SecurityCountrySchema,
  'foundation_security_countries',
);
