'use strict';

const { createValidator } = require('../../internal');
const { EXCEPTION_KINDS, BLOCK_STATUSES } = require('../shared/security.constants');

const exceptionCreateSchema = createValidator({
  kind: { type: 'string', required: true, enum: EXCEPTION_KINDS },
  value: { type: 'string', required: true, trim: true, minLength: 3, maxLength: 254 },
  notes: { type: 'string', trim: true, maxLength: 300 },
});

const exceptionUpdateSchema = createValidator({
  kind: { type: 'string', enum: EXCEPTION_KINDS },
  value: { type: 'string', trim: true, minLength: 3, maxLength: 254 },
  status: { type: 'string', enum: BLOCK_STATUSES },
  notes: { type: 'string', trim: true, maxLength: 300 },
});

module.exports = { exceptionCreateSchema, exceptionUpdateSchema };
