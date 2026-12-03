'use strict';

const { mongoose, applyPlatformSchema } = require('../internal');
const {
  CASH_WITHDRAWAL_REASONS,
  CASH_WITHDRAWAL_METHODS,
  CASH_WITHDRAWAL_METHOD,
} = require('../foundation.constants');

/** Dinero que sale de caja sin ser una venta, compra o costo de producto. */
const CashWithdrawalSchema = applyPlatformSchema({
  userId: { type: Number, required: true, index: true },
  date: { type: Date, required: true, index: true },
  amount: { type: Number, required: true, min: 0.01 },
  reason: { type: String, enum: CASH_WITHDRAWAL_REASONS, required: true },
  beneficiary: { type: String, trim: true, default: '', maxlength: 120 },
  method: { type: String, enum: CASH_WITHDRAWAL_METHODS, default: CASH_WITHDRAWAL_METHOD.CASH },
  reference: { type: String, trim: true, default: '', maxlength: 120 },
  notes: { type: String, trim: true, default: '', maxlength: 1000 },
  recordedById: { type: Number, required: true, min: 1 },
  recordedBySnapshot: { name: { type: String, default: '' } },
});

CashWithdrawalSchema.index({ userId: 1, date: -1, _id: -1 });
CashWithdrawalSchema.index({ userId: 1, reason: 1, date: -1 });
CashWithdrawalSchema.index({ userId: 1, method: 1, date: -1 });

module.exports = mongoose.model('foundation_cash_withdrawals', CashWithdrawalSchema);
