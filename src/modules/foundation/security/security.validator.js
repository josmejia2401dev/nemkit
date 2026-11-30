'use strict';

const { createValidator } = require('../internal');
const {
  BLOCK_KINDS,
  IP_BLOCK_KINDS,
  BLOCK_REASONS,
  BLOCK_STATUSES,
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

module.exports = {
  blockedEmailCreateSchema,
  blockedEmailUpdateSchema,
  blockedIpCreateSchema,
  blockedIpUpdateSchema,
};
