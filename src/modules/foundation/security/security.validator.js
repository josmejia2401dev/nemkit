'use strict';

const { createValidator } = require('../internal');
const {
  BLOCK_KINDS,
  IP_BLOCK_KINDS,
  BLOCK_REASONS,
  BLOCK_STATUSES,
  COUNTRY_ACTIONS,
  EXCEPTION_KINDS,
  GEO_MODES,
  GEO_UNKNOWN_ACTIONS,
  REVIEW_STATUSES,
} = require('./security.constants');

const blockedEmailCreateSchema = createValidator({
  value: { type: 'string', required: true, trim: true, minLength: 3, maxLength: 254 },
  kind: { type: 'string', required: true, enum: BLOCK_KINDS },
  reason: { type: 'string', enum: BLOCK_REASONS },
  status: { type: 'string', enum: BLOCK_STATUSES },
  expiresAt: { type: 'date' },
  notes: { type: 'string', trim: true, maxLength: 500 },
});

const blockedEmailUpdateSchema = createValidator({
  value: { type: 'string', trim: true, minLength: 3, maxLength: 254 },
  kind: { type: 'string', enum: BLOCK_KINDS },
  reason: { type: 'string', enum: BLOCK_REASONS },
  status: { type: 'string', enum: BLOCK_STATUSES },
  expiresAt: { type: 'date' },
  notes: { type: 'string', trim: true, maxLength: 500 },
});

const blockedIpCreateSchema = createValidator({
  value: { type: 'string', required: true, trim: true, minLength: 2, maxLength: 64 },
  kind: { type: 'string', required: true, enum: IP_BLOCK_KINDS },
  reason: { type: 'string', enum: BLOCK_REASONS },
  status: { type: 'string', enum: BLOCK_STATUSES },
  country: { type: 'string', trim: true, uppercase: true, maxLength: 2 },
  expiresAt: { type: 'date' },
  notes: { type: 'string', trim: true, maxLength: 500 },
});

const blockedIpUpdateSchema = createValidator({
  value: { type: 'string', trim: true, minLength: 2, maxLength: 64 },
  kind: { type: 'string', enum: IP_BLOCK_KINDS },
  reason: { type: 'string', enum: BLOCK_REASONS },
  status: { type: 'string', enum: BLOCK_STATUSES },
  country: { type: 'string', trim: true, uppercase: true, maxLength: 2 },
  expiresAt: { type: 'date' },
  notes: { type: 'string', trim: true, maxLength: 500 },
});

/** Configuración del motor: acepta parciales (solo lo que el panel cambia). */
const settingsUpdateSchema = createValidator({
  registrationEnabled: { type: 'boolean' },
  captchaRequired: { type: 'boolean' },
  geoEnabled: { type: 'boolean' },
  geoMode: { type: 'string', enum: GEO_MODES },
  geoUnknownAction: { type: 'string', enum: GEO_UNKNOWN_ACTIONS },
  rateLimitIp: { type: 'number', min: 1, max: 10000 },
  rateLimitEmail: { type: 'number', min: 1, max: 10000 },
  rateLimitSubnet: { type: 'number', min: 1, max: 10000 },
  rateLimitWindowMs: { type: 'number', min: 60000, max: 86400000 },
  auditRetentionDays: { type: 'number', min: 1, max: 3650 },
});

/** Alta individual (`code`) o masiva (`codes` como lista o texto pegado). */
const countryCreateSchema = createValidator({
  code: { type: 'string', trim: true, uppercase: true, maxLength: 64 },
  codes: { trim: true, maxLength: 2000 },
  action: { type: 'string', enum: COUNTRY_ACTIONS },
  status: { type: 'string', enum: BLOCK_STATUSES },
  expiresAt: { type: 'date' },
  clearExpiration: { type: 'boolean' },
  notes: { type: 'string', trim: true, maxLength: 300 },
});

const countryUpdateSchema = createValidator({
  action: { type: 'string', enum: COUNTRY_ACTIONS },
  status: { type: 'string', enum: BLOCK_STATUSES },
  expiresAt: { type: 'date' },
  clearExpiration: { type: 'boolean' },
  notes: { type: 'string', trim: true, maxLength: 300 },
});

const countryBulkSchema = createValidator({
  ids: { type: 'array', required: true },
  operation: {
    type: 'string',
    required: true,
    enum: ['enable', 'disable', 'allow', 'block'],
  },
});

/** Revisión de un intento: solo cambia el estado del flujo, no la evidencia. */
const attemptUpdateSchema = createValidator({
  reviewStatus: { type: 'string', required: true, enum: REVIEW_STATUSES },
  reviewNotes: { type: 'string', trim: true, maxLength: 500 },
});

const attemptBlockSchema = createValidator({
  scope: { type: 'string', required: true, enum: ['email', 'domain', 'ip', 'subnet'] },
  reason: { type: 'string', enum: BLOCK_REASONS },
  notes: { type: 'string', trim: true, maxLength: 300 },
});

const attemptBulkBlockSchema = createValidator({
  ids: { type: 'array', required: true },
  includeSubnet: { type: 'boolean' },
  blockEmail: { type: 'boolean' },
  blockIp: { type: 'boolean' },
  notes: { type: 'string', trim: true, maxLength: 300 },
});

const attemptPurgeSchema = createValidator({
  before: { type: 'date', required: true },
  decision: { type: 'string', enum: ['allowed', 'rejected', 'blocked'] },
  reviewStatus: { type: 'string', enum: REVIEW_STATUSES },
});

const exceptionCreateSchema = createValidator({
  kind: { type: 'string', required: true, enum: EXCEPTION_KINDS },
  value: { type: 'string', required: true, trim: true, minLength: 3, maxLength: 254 },
  expiresAt: { type: 'date' },
  notes: { type: 'string', trim: true, maxLength: 300 },
});

const exceptionUpdateSchema = createValidator({
  kind: { type: 'string', enum: EXCEPTION_KINDS },
  value: { type: 'string', trim: true, minLength: 3, maxLength: 254 },
  status: { type: 'string', enum: BLOCK_STATUSES },
  expiresAt: { type: 'date' },
  clearExpiration: { type: 'boolean' },
  notes: { type: 'string', trim: true, maxLength: 300 },
});

module.exports = {
  blockedEmailCreateSchema,
  blockedEmailUpdateSchema,
  blockedIpCreateSchema,
  blockedIpUpdateSchema,
  settingsUpdateSchema,
  countryCreateSchema,
  countryUpdateSchema,
  countryBulkSchema,
  attemptUpdateSchema,
  attemptBlockSchema,
  attemptBulkBlockSchema,
  attemptPurgeSchema,
  exceptionCreateSchema,
  exceptionUpdateSchema,
};
