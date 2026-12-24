'use strict';

const { createValidator, validatePassword } = require('../internal');

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Valida `YYYY-MM-DD` y que la fecha exista de verdad en el calendario. */
function isCalendarDate(value) {
  if (!DATE_ONLY_PATTERN.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function fiscalDateRules(field) {
  return {
    type: 'string',
    trim: true,
    maxLength: 10,
    custom: (value) => {
      if (!DATE_ONLY_PATTERN.test(value)) return `${field} must use YYYY-MM-DD format`;
      if (!isCalendarDate(value)) return `${field} must be a valid calendar date`;
      return null;
    },
  };
}

// Actualización PARCIAL del perfil de empresa: todos los campos son opcionales
// (permite editar solo el negocio, o solo nombre/correo). El controller exige
// que venga al menos uno.
const profileSchema = createValidator({
  // El correo electrónico es el identificador de la cuenta y no se edita aquí.
  fullName: { type: 'string', trim: true, minLength: 2, maxLength: 100 },
  // Datos del negocio (empresa): se editan desde el propio perfil del dueño.
  companyName: { type: 'string', trim: true, minLength: 2, maxLength: 100 },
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
  taxResponsibilities: { type: 'array' },
  invoiceResolutionNumber: { type: 'string', trim: true, maxLength: 60 },
  invoiceResolutionDate: fiscalDateRules('invoiceResolutionDate'),
  invoicePrefix: { type: 'string', trim: true, uppercase: true, maxLength: 4 },
  invoiceRangeFrom: { type: 'string', trim: true, maxLength: 20 },
  invoiceRangeTo: { type: 'string', trim: true, maxLength: 20 },
  invoiceResolutionValidFrom: fiscalDateRules('invoiceResolutionValidFrom'),
  invoiceResolutionValidUntil: fiscalDateRules('invoiceResolutionValidUntil'),
});

const passwordSchema = createValidator({
  currentPassword: { type: 'string', required: true, minLength: 1, maxLength: 128 },
  newPassword: {
    type: 'string',
    required: true,
    maxLength: 128,
    custom: (value) => validatePassword(value),
  },
  turnstileToken: { type: 'string', trim: true, maxLength: 2048 },
});

module.exports = { profileSchema, passwordSchema };
