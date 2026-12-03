'use strict';

const { createValidator } = require('../internal');
const {
  CASH_WITHDRAWAL_REASONS,
  CASH_WITHDRAWAL_METHODS,
} = require('../foundation.constants');

const createSchema = createValidator({
  date: { type: 'date' },
  amount: { type: 'number', required: true, min: 0.01 },
  reason: { type: 'string', required: true, enum: CASH_WITHDRAWAL_REASONS },
  beneficiary: { type: 'string', trim: true, maxLength: 120 },
  method: { type: 'string', enum: CASH_WITHDRAWAL_METHODS },
  reference: { type: 'string', trim: true, maxLength: 120 },
  notes: { type: 'string', trim: true, maxLength: 1000 },
});
const updateSchema = createValidator({
  date: { type: 'date' },
  amount: { type: 'number', min: 0.01 },
  reason: { type: 'string', enum: CASH_WITHDRAWAL_REASONS },
  beneficiary: { type: 'string', trim: true, maxLength: 120 },
  method: { type: 'string', enum: CASH_WITHDRAWAL_METHODS },
  reference: { type: 'string', trim: true, maxLength: 120 },
  notes: { type: 'string', trim: true, maxLength: 1000 },
});
const listQuerySchema = createValidator({
  page: { type: 'number', toNumber: true, min: 1, max: 100000 },
  limit: { type: 'number', toNumber: true, min: 1, max: 100 },
  from: { type: 'date' },
  to: { type: 'date' },
  reason: { type: 'string', enum: CASH_WITHDRAWAL_REASONS },
  method: { type: 'string', enum: CASH_WITHDRAWAL_METHODS },
});
const summaryQuerySchema = createValidator({
  from: { type: 'date', required: true },
  to: { type: 'date', required: true },
});

module.exports = {
  createSchema,
  updateSchema,
  listQuerySchema,
  summaryQuerySchema,
};
