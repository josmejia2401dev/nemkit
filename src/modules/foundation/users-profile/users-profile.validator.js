'use strict';

const { createValidator } = require('../internal');

// Actualización PARCIAL del perfil de empresa: todos los campos son opcionales
// (permite editar solo el negocio, o solo nombre/correo). El controller exige
// que venga al menos uno.
const profileSchema = createValidator({
  fullName: { type: 'string', trim: true, minLength: 2, maxLength: 100 },
  email: { type: 'email', trim: true, lowercase: true, maxLength: 254 },
  // Datos del negocio (empresa): se editan desde el propio perfil del dueño.
  companyName: { type: 'string', trim: true, maxLength: 100 },
  businessType: { type: 'string', enum: ['retail', 'restaurant'] },
  logoUrl: { type: 'string', trim: true, maxLength: 300000 },
  whatsapp: { type: 'string', trim: true, maxLength: 20 },
  // Datos fiscales del emisor y autorización de numeración DIAN.
  phone: { type: 'string', trim: true, maxLength: 40 },
  documentType: { type: 'string', enum: ['CC', 'NIT'] },
  documentNumber: { type: 'string', trim: true, uppercase: true, maxLength: 40 },
  nitVerificationDigit: { type: 'string', trim: true, maxLength: 1 },
  fiscalAddress: { type: 'string', trim: true, maxLength: 200 },
  fiscalCity: { type: 'string', trim: true, maxLength: 100 },
  fiscalDepartment: { type: 'string', trim: true, maxLength: 100 },
  taxRegime: { type: 'string', trim: true, maxLength: 40 },
  invoiceResolutionNumber: { type: 'string', trim: true, maxLength: 60 },
  invoiceResolutionDate: { type: 'string', trim: true, maxLength: 10 },
  invoicePrefix: { type: 'string', trim: true, uppercase: true, maxLength: 4 },
  invoiceRangeFrom: { type: 'string', trim: true, maxLength: 20 },
  invoiceRangeTo: { type: 'string', trim: true, maxLength: 20 },
  invoiceResolutionValidFrom: { type: 'string', trim: true, maxLength: 10 },
  invoiceResolutionValidUntil: { type: 'string', trim: true, maxLength: 10 },
});

const passwordSchema = createValidator({
  currentPassword: { type: 'string', required: true, minLength: 1, maxLength: 128 },
  newPassword: { type: 'string', required: true, minLength: 6, maxLength: 128 },
});

module.exports = { profileSchema, passwordSchema };
