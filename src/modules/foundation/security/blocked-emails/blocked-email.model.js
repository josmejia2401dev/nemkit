'use strict';

const { mongoose, applyPlatformSchema, RECORD_STATUS } = require('../../internal');
const {
  BLOCK_KINDS,
  BLOCK_STATUS,
  BLOCK_STATUSES,
  BLOCK_SOURCES,
  BLOCK_REASON,
  BLOCK_REASONS,
} = require('../security.constants');

const BlockedEmailSchema = applyPlatformSchema({
  value: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
  kind: { type: String, enum: BLOCK_KINDS, required: true, index: true },
  reason: { type: String, enum: BLOCK_REASONS, default: BLOCK_REASON.MANUAL, index: true },
  source: { type: String, enum: BLOCK_SOURCES, default: 'manual' },
  status: { type: String, enum: BLOCK_STATUSES, default: BLOCK_STATUS.ACTIVE, index: true },
  expiresAt: { type: Date, default: null },
  notes: { type: String, trim: true, default: '', maxlength: 500 },
});

// Un mismo correo/dominio solo puede tener un bloqueo activo vigente.
BlockedEmailSchema.index(
  { kind: 1, value: 1 },
  {
    unique: true,
    partialFilterExpression: {
      recordStatus: RECORD_STATUS.ACTIVE,
      status: BLOCK_STATUS.ACTIVE,
    },
  },
);
BlockedEmailSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model(
  'foundation_security_blocked_emails',
  BlockedEmailSchema,
  'foundation_security_blocked_emails',
);
