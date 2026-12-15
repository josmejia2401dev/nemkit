'use strict';

const { mongoose, applyPlatformSchema } = require('../internal');

const PAYMENT_STATUS = Object.freeze({
  PENDING: 'pending',
  PAID: 'paid',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
});
const PAYMENT_STATUSES = Object.freeze(Object.values(PAYMENT_STATUS));

const PAYMENT_METHOD = Object.freeze({
  NEQUI: 'nequi',
  TRANSFER: 'transfer',
  CASH: 'cash',
  CARD: 'card',
  OTHER: 'other',
});
const PAYMENT_METHODS = Object.freeze(Object.values(PAYMENT_METHOD));

/**
 * Pago/factura de suscripción de una empresa. La escribe el sistema de pagos
 * externo (aún no construido); foundation solo expone lectura al titular y al
 * super administrador.
 */
const PaymentSchema = applyPlatformSchema({
  userId: { type: Number, required: true, index: true },
  userSnapshot: {
    fullName: { type: String, default: '' },
    email: { type: String, default: '' },
    companyName: { type: String, default: '' },
  },
  planCode: { type: String, required: true, trim: true, maxlength: 64 },
  planName: { type: String, trim: true, default: '', maxlength: 120 },
  period: { type: String, trim: true, default: '', maxlength: 20 },
  amount: { type: Number, required: true, min: 0.01 },
  currency: { type: String, trim: true, uppercase: true, default: 'COP', maxlength: 3 },
  status: { type: String, enum: PAYMENT_STATUSES, default: PAYMENT_STATUS.PENDING, index: true },
  method: { type: String, enum: PAYMENT_METHODS, default: PAYMENT_METHOD.NEQUI },
  reference: { type: String, trim: true, default: '', maxlength: 120 },
  notes: { type: String, trim: true, default: '', maxlength: 1000 },
  paidAt: { type: Date, default: null, index: true },
});

PaymentSchema.index({ userId: 1, createdAt: -1, _id: -1 });
PaymentSchema.index({ status: 1, createdAt: -1 });
PaymentSchema.index({ planCode: 1, createdAt: -1 });

const Payment = mongoose.model('foundation_payments', PaymentSchema, 'foundation_payments');

module.exports = {
  Payment,
  PAYMENT_STATUS,
  PAYMENT_STATUSES,
  PAYMENT_METHOD,
  PAYMENT_METHODS,
};
