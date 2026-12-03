'use strict';

const { mongoose, applyPlatformSchema, RECORD_STATUS } = require('../internal');
const { CUSTOMER_STATUS, CUSTOMER_STATUSES } = require('../foundation.constants');

/** Proveedor maestro de una empresa. Transversal y sin lógica de producto. */
const SupplierSchema = applyPlatformSchema({
  userId: { type: Number, required: true, index: true },
  code: { type: String, trim: true, uppercase: true, default: '', maxlength: 24 },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  documentNumber: { type: String, trim: true, uppercase: true, default: '', maxlength: 40 },
  phone: { type: String, trim: true, default: '', maxlength: 40 },
  email: { type: String, trim: true, lowercase: true, default: '', maxlength: 254 },
  address: { type: String, trim: true, default: '', maxlength: 300 },
  notes: { type: String, trim: true, default: '', maxlength: 1000 },
  status: { type: String, enum: CUSTOMER_STATUSES, default: CUSTOMER_STATUS.ACTIVE, index: true },
});

SupplierSchema.index(
  { userId: 1, documentNumber: 1 },
  {
    unique: true,
    partialFilterExpression: {
      recordStatus: RECORD_STATUS.ACTIVE,
      documentNumber: { $gt: '' },
    },
  },
);
SupplierSchema.index(
  { userId: 1, code: 1 },
  {
    unique: true,
    partialFilterExpression: {
      recordStatus: RECORD_STATUS.ACTIVE,
      code: { $gt: '' },
    },
  },
);
SupplierSchema.index({ userId: 1, status: 1, name: 1 });
SupplierSchema.index({ userId: 1, phone: 1 });

module.exports = mongoose.model('foundation_suppliers', SupplierSchema);
