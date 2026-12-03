'use strict';

const { mongoose, applyPlatformSchema, RECORD_STATUS } = require('../../internal');
const {
  IP_BLOCK_KINDS,
  BLOCK_STATUS,
  BLOCK_STATUSES,
  BLOCK_SOURCES,
  BLOCK_REASON,
  BLOCK_REASONS,
} = require('../security.constants');

const BlockedIpSchema = applyPlatformSchema({
  value: { type: String, required: true, trim: true, lowercase: true, maxlength: 64 },
  kind: { type: String, enum: IP_BLOCK_KINDS, required: true, index: true },
  reason: { type: String, enum: BLOCK_REASONS, default: BLOCK_REASON.MANUAL, index: true },
  source: { type: String, enum: BLOCK_SOURCES, default: 'manual' },
  country: { type: String, trim: true, uppercase: true, default: null, maxlength: 2 },
  status: { type: String, enum: BLOCK_STATUSES, default: BLOCK_STATUS.ACTIVE, index: true },
  expiresAt: { type: Date, default: null },
  notes: { type: String, trim: true, default: '', maxlength: 500 },
});

BlockedIpSchema.index(
  { value: 1 },
  {
    unique: true,
    partialFilterExpression: {
      recordStatus: RECORD_STATUS.ACTIVE,
      status: BLOCK_STATUS.ACTIVE,
    },
  },
);
BlockedIpSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model(
  'foundation_security_blocked_ips',
  BlockedIpSchema,
  'foundation_security_blocked_ips',
);
