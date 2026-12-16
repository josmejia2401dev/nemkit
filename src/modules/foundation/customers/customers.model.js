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
  documentType: {
    type: String,
    enum: ['CC', 'CE', 'NIT', 'PAS', 'TI', 'FINAL_CONSUMER'],
    default: 'CC',
  },
  documentNumber: { type: String, trim: true, uppercase: true, default: '', maxlength: 40 },
  nitVerificationDigit: { type: String, trim: true, default: '', maxlength: 1 },
  phone: { type: String, trim: true, default: '', maxlength: 40 },
  email: { type: String, trim: true, lowercase: true, default: '', maxlength: 254 },
  birthDate: { type: Date, default: null },
  gender: { type: String, enum: CUSTOMER_GENDERS, default: null },
  address: { type: String, trim: true, default: '', maxlength: 300 },
  fiscalCity: { type: String, trim: true, default: '', maxlength: 100 },
  fiscalDepartment: { type: String, trim: true, default: '', maxlength: 100 },
  taxRegime: { type: String, trim: true, default: '', maxlength: 40 },
  taxResponsibilities: { type: [String], default: [] },
  notes: { type: String, trim: true, default: '', maxlength: 1000 },
  emailConsent: { type: Boolean, default: false },
  // Cliente semilla del sistema (p. ej. Consumidor Final): no se edita, no
  // elimina, no cuenta para límites ni métricas de clientes.
  isSystem: { type: Boolean, default: false, index: true },
  systemKey: { type: String, trim: true, default: '', maxlength: 40 },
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
CustomerSchema.index(
  { userId: 1, systemKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      recordStatus: RECORD_STATUS.ACTIVE,
      systemKey: { $gt: '' },
    },
  },
);
CustomerSchema.index({ userId: 1, status: 1, fullName: 1 });
CustomerSchema.index({ userId: 1, phone: 1 });

module.exports = mongoose.model('foundation_customers', CustomerSchema);
