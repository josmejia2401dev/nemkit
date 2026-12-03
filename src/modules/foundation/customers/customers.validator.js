'use strict';

const { createValidator, PATTERNS } = require('../internal');
const {
  CUSTOMER_STATUSES,
  CUSTOMER_GENDERS,
} = require('../foundation.constants');

const fields = {
  fullName: { type: 'string', trim: true, minLength: 2, maxLength: 120 },
  documentNumber: {
    type: 'string',
    trim: true,
    uppercase: true,
    minLength: 4,
    maxLength: 40,
    pattern: /^[0-9A-Z.\-]+$/,
  },
  phone: {
    type: 'string',
    trim: true,
    minLength: 7,
    maxLength: 20,
    pattern: PATTERNS.PHONE,
  },
  email: { type: 'email', trim: true, lowercase: true, maxLength: 254 },
  birthDate: { type: 'date' },
  gender: { type: 'string', enum: CUSTOMER_GENDERS },
  address: { type: 'string', trim: true, maxLength: 300 },
  notes: { type: 'string', trim: true, maxLength: 1000 },
  emailConsent: { type: 'boolean' },
  status: { type: 'string', enum: CUSTOMER_STATUSES },
};

const createSchema = createValidator({
  ...fields,
  fullName: { ...fields.fullName, required: true },
  documentNumber: { ...fields.documentNumber, required: true },
  phone: { ...fields.phone, required: true },
});
const updateSchema = createValidator(fields);
const statusSchema = createValidator({
  status: { type: 'string', required: true, enum: CUSTOMER_STATUSES },
});
const listQuerySchema = createValidator({
  page: { type: 'number', toNumber: true, min: 1, max: 100000 },
  limit: { type: 'number', toNumber: true, min: 1, max: 100 },
  status: { type: 'string', enum: ['all', ...CUSTOMER_STATUSES] },
  search: { type: 'string', trim: true, maxLength: 100 },
});
const optionsQuerySchema = createValidator({
  search: { type: 'string', trim: true, maxLength: 100 },
});

module.exports = {
  createSchema,
  updateSchema,
  statusSchema,
  listQuerySchema,
  optionsQuerySchema,
};
