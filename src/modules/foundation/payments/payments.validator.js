'use strict';

const { createValidator } = require('../internal');
const { PAYMENT_STATUSES, PAYMENT_METHODS } = require('./payments.model');

const isInteger = (value, field) => (Number.isSafeInteger(value) ? null : `${field} must be an integer`);

const listQuerySchema = createValidator({
  page: { type: 'number', toNumber: true, min: 1, max: 100000, custom: isInteger },
  limit: { type: 'number', toNumber: true, min: 1, max: 100, custom: isInteger },
  status: { type: 'string', enum: PAYMENT_STATUSES },
  planCode: { type: 'string', trim: true, maxLength: 64 },
  search: { type: 'string', trim: true, maxLength: 100 },
});

const paymentIdSchema = createValidator({
  id: { type: 'number', required: true, toNumber: true, min: 1, custom: isInteger },
});

/** Payload interno para el sistema de pagos que registre movimientos. */
const paymentCreateSchema = createValidator({
  userId: { type: 'number', required: true, min: 1, custom: isInteger },
  planCode: { type: 'string', required: true, trim: true, minLength: 2, maxLength: 64 },
  planName: { type: 'string', trim: true, maxLength: 120 },
  period: { type: 'string', trim: true, maxLength: 20 },
  amount: { type: 'number', required: true, min: 0.01 },
  currency: { type: 'string', trim: true, uppercase: true, maxLength: 3, pattern: /^[A-Z]{3}$/ },
  status: { type: 'string', enum: PAYMENT_STATUSES },
  method: { type: 'string', enum: PAYMENT_METHODS },
  reference: { type: 'string', trim: true, maxLength: 120 },
  notes: { type: 'string', trim: true, maxLength: 1000 },
  paidAt: { type: 'date' },
});

module.exports = { listQuerySchema, paymentIdSchema, paymentCreateSchema };
