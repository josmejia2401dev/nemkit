'use strict';

const { createValidator } = require('../../internal');
const { BLOCK_STATUSES } = require('../shared/security.constants');

/** Alta individual (`code`) o masiva (`codes` como lista o texto pegado). */
const countryCreateSchema = createValidator({
  code: { type: 'string', trim: true, uppercase: true, maxLength: 64 },
  codes: { trim: true, maxLength: 2000 },
  status: { type: 'string', enum: BLOCK_STATUSES },
  notes: { type: 'string', trim: true, maxLength: 300 },
});

const countryUpdateSchema = createValidator({
  status: { type: 'string', enum: BLOCK_STATUSES },
  notes: { type: 'string', trim: true, maxLength: 300 },
});

const countryBulkSchema = createValidator({
  ids: { type: 'array', required: true },
  operation: {
    type: 'string',
    required: true,
    enum: ['enable', 'disable'],
  },
});

module.exports = { countryCreateSchema, countryUpdateSchema, countryBulkSchema };
