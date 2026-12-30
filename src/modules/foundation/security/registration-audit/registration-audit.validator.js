'use strict';

const { createValidator } = require('../../internal');
const { BLOCK_REASONS, REVIEW_STATUSES } = require('../shared/security.constants');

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
  ids: { type: 'array' },
  all: { type: 'boolean' },
  olderThanDays: {
    type: 'number',
    min: 1,
    max: 3650,
    custom: (value) => (Number.isSafeInteger(value) ? null : 'olderThanDays must be an integer'),
  },
});

module.exports = {
  attemptUpdateSchema,
  attemptBlockSchema,
  attemptBulkBlockSchema,
  attemptPurgeSchema,
};
