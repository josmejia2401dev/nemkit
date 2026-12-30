'use strict';

const { createValidator } = require('../../internal');
const {
  COUNTRY_SOURCES,
  AUDIT_EVENT_TYPES,
  REGISTRATION_DECISIONS,
} = require('../security.constants');

const listObservationsSchema = createValidator({
  page: { type: 'number', toNumber: true, min: 1 },
  limit: { type: 'number', toNumber: true, min: 1, max: 100 },
  search: { type: 'string', trim: true, maxLength: 100 },
  country: {
    type: 'string',
    trim: true,
    uppercase: true,
    minLength: 2,
    maxLength: 2,
    pattern: /^[A-Z]{2}$/,
  },
  countrySource: { type: 'string', trim: true, enum: COUNTRY_SOURCES },
  eventType: { type: 'string', trim: true, enum: AUDIT_EVENT_TYPES },
  decision: { type: 'string', trim: true, enum: REGISTRATION_DECISIONS },
  requestId: { type: 'string', trim: true, maxLength: 128 },
  userId: { type: 'number', toNumber: true, min: 1 },
  from: { type: 'date' },
  to: { type: 'date' },
});

module.exports = { listObservationsSchema };
