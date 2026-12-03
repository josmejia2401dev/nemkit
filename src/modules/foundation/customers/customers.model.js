'use strict';

const { mongoose, applyPlatformSchema, RECORD_STATUS } = require('../internal');
const {
  CUSTOMER_STATUS,
  CUSTOMER_STATUSES,
  CUSTOMER_GENDERS,
} = require('../foundation.constants');

/**
 * Cliente/contacto maestro de una empresa. Es transversal a todos los
 * productos: no conoce ventas, membresías ni métricas de dominio.
 */
const CustomerSchema = applyPlatformSchema({
  userId: { type: Number, required: true, index: true },
  code: { type: String, trim: true, uppercase: true, default: '', maxlength: 24 },
  fullName: { type: String, required: true, trim: true, maxlength: 120 },
  documentNumber: { type: String, trim: true, uppercase: true, default: '', maxlength: 40 },
  phone: { type: String, trim: true, default: '', maxlength: 40 },
  email: { type: String, trim: true, lowercase: true, default: '', maxlength: 254 },
  birthDate: { type: Date, default: null },
  gender: { type: String, enum: CUSTOMER_GENDERS, default: null },
  address: { type: String, trim: true, default: '', maxlength: 300 },
  notes: { type: String, trim: true, default: '', maxlength: 1000 },
  emailConsent: { type: Boolean, default: false },
  status: { type: String, enum: CUSTOMER_STATUSES, default: CUSTOMER_STATUS.ACTIVE, index: true },
});

CustomerSchema.index(
  { userId: 1, documentNumber: 1 },
  {
    unique: true,
    partialFilterExpression: {
      recordStatus: RECORD_STATUS.ACTIVE,
      documentNumber: { $gt: '' },
    },
  },
);
CustomerSchema.index(
  { userId: 1, code: 1 },
  {
    unique: true,
    partialFilterExpression: {
      recordStatus: RECORD_STATUS.ACTIVE,
      code: { $gt: '' },
    },
  },
);
CustomerSchema.index({ userId: 1, status: 1, fullName: 1 });
CustomerSchema.index({ userId: 1, phone: 1 });

module.exports = mongoose.model('foundation_customers', CustomerSchema);
