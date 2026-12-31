'use strict';

const { createValidator, PATTERNS } = require('../internal');
const { CUSTOMER_STATUSES } = require('../foundation.constants');

const fields = {
  name: { type: 'string', trim: true, minLength: 2, maxLength: 120 },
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
  address: { type: 'string', trim: true, maxLength: 300 },
  notes: { type: 'string', trim: true, maxLength: 1000 },
  status: { type: 'string', enum: CUSTOMER_STATUSES },
};

const createSchema = createValidator({
  ...fields,
  name: { ...fields.name, required: true },
});
// `allowEmpty`: en edición, `''` borra el campo (no se puede omitir y borrar a la vez).
const updateSchema = createValidator({
  ...fields,
  documentNumber: { ...fields.documentNumber, allowEmpty: true },
  phone: { ...fields.phone, allowEmpty: true },
  email: { ...fields.email, allowEmpty: true },
  address: { ...fields.address, allowEmpty: true },
  notes: { ...fields.notes, allowEmpty: true },
});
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
