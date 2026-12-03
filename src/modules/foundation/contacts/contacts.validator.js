'use strict';

const { createValidator } = require('../internal');
const { CUSTOMER_STATUSES, CONTACT_KIND } = require('../foundation.constants');

const listQuerySchema = createValidator({
  page: { type: 'number', toNumber: true, min: 1, max: 100000 },
  limit: { type: 'number', toNumber: true, min: 1, max: 100 },
  search: { type: 'string', trim: true, maxLength: 100 },
  status: { type: 'string', enum: CUSTOMER_STATUSES },
  kind: { type: 'string', enum: ['all', ...Object.values(CONTACT_KIND)] },
});
const optionsQuerySchema = createValidator({
  search: { type: 'string', trim: true, maxLength: 100 },
  kind: { type: 'string', enum: ['all', ...Object.values(CONTACT_KIND)] },
});

module.exports = { listQuerySchema, optionsQuerySchema };
