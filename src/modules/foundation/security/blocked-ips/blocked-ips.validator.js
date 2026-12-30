'use strict';

const { createValidator } = require('../../internal');
const { IP_BLOCK_KINDS, BLOCK_REASONS, BLOCK_STATUSES } = require('../shared/security.constants');

const blockedIpCreateSchema = createValidator({
  value: { type: 'string', required: true, trim: true, minLength: 2, maxLength: 64 },
  kind: { type: 'string', required: true, enum: IP_BLOCK_KINDS },
  reason: { type: 'string', enum: BLOCK_REASONS },
  status: { type: 'string', enum: BLOCK_STATUSES },
  country: { type: 'string', trim: true, uppercase: true, maxLength: 2 },
  notes: { type: 'string', trim: true, maxLength: 500 },
});

const blockedIpUpdateSchema = createValidator({
  value: { type: 'string', trim: true, minLength: 2, maxLength: 64 },
  kind: { type: 'string', enum: IP_BLOCK_KINDS },
  reason: { type: 'string', enum: BLOCK_REASONS },
  status: { type: 'string', enum: BLOCK_STATUSES },
  country: { type: 'string', trim: true, uppercase: true, maxLength: 2 },
  notes: { type: 'string', trim: true, maxLength: 500 },
});

module.exports = { blockedIpCreateSchema, blockedIpUpdateSchema };
