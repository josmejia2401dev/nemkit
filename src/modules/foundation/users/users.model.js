'use strict';

const { mongoose, applyPlatformSchema, RECORD_STATUS } = require('../internal');
const { getRoles, getBusinessTypes } = require('../context');
const { ACCOUNT_TYPES } = require('../foundation.constants');
const { DEFAULT_PLAN } = require('../foundation.constants');

const UserSchema = applyPlatformSchema({
  fullName:     { type: String, required: true, trim: true, maxlength: 100 },
  email:        { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
  emailVerified: { type: Boolean, default: false, index: true },
  passwordHash: { type: String, required: true, select: false },
  roles:        [{ type: String, enum: getRoles(), default: 'USER' }],
  accountType:  { type: String, enum: ACCOUNT_TYPES, default: null, index: true },
  // Datos de contacto e identificación del titular. Se imprimen en el
  // comprobante de venta como datos del emisor.
  phone:          { type: String, trim: true, default: '', maxlength: 40 },
  documentType:   { type: String, enum: ['CC', 'NIT'], default: 'CC' },
  documentNumber: { type: String, trim: true, uppercase: true, default: '', maxlength: 40 },
  nitVerificationDigit: { type: String, trim: true, default: '', maxlength: 1 },
  // Nombre de la empresa (solo lo diligencia el dueño de la cuenta).
  companyName:  { type: String, trim: true, default: '', maxlength: 100 },
  // Datos fiscales del emisor y autorización de numeración DIAN (se imprimen
  // en el comprobante de venta). No convierten a NemKit en facturador electrónico.
  fiscalAddress:  { type: String, trim: true, default: '', maxlength: 200 },
  fiscalCity:     { type: String, trim: true, default: '', maxlength: 100 },
  fiscalDepartment: { type: String, trim: true, default: '', maxlength: 100 },
  taxRegime:      { type: String, trim: true, default: '', maxlength: 40 },
  taxResponsibilities: { type: [String], default: [] },
  invoiceResolutionNumber: { type: String, trim: true, default: '', maxlength: 60 },
  invoiceResolutionDate:   { type: String, trim: true, default: '', maxlength: 10 },
  invoicePrefix:           { type: String, trim: true, uppercase: true, default: '', maxlength: 4 },
  invoiceRangeFrom:        { type: String, trim: true, default: '', maxlength: 20 },
  invoiceRangeTo:          { type: String, trim: true, default: '', maxlength: 20 },
  invoiceResolutionValidFrom:  { type: String, trim: true, default: '', maxlength: 10 },
  invoiceResolutionValidUntil: { type: String, trim: true, default: '', maxlength: 10 },
  // Tipo de negocio del dueño: activa funciones específicas (p. ej. cocina).
  businessType: { type: String, enum: getBusinessTypes(), default: 'retail' },
  // Marca de la empresa: logo (data URL acotada) y WhatsApp para el catálogo.
  companyLogoUrl: { type: String, trim: true, default: '', maxlength: 300000 },
  companyWhatsapp: { type: String, trim: true, default: '', maxlength: 20 },
  // Referencia al plan. Precio y límites se resuelven siempre desde
  // `limits.constants.js`; aquí solo se guarda el código del plan.
  limitUsage: {
    plan: {
      code: { type: String, default: DEFAULT_PLAN },
    },
    used: {
      // Consumo del mes (`YYYY-MM`). Los límites `total` no usan este bloque.
      period: { type: String, default: null },
      values: { type: mongoose.Schema.Types.Mixed, default: {} },
      updatedAt: { type: Date, default: null },
    },
    // Reservas temporales por límite mientras se completa la operación. Los
    // límites `total` viven en counters en vivo; estas reservas evitan que
    // peticiones concurrentes sobrepasen el cupo.
    reservations: { type: mongoose.Schema.Types.Mixed, default: {} },
    // Marca de la última reserva por límite; una reserva más antigua que el
    // lease se considera abandonada por un proceso caído.
    reservedAt: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  // Usuario dueño de la empresa asociada; null para cuentas sin empresa.
  userId:       { type: Number, default: null, index: true },
  // Empleado vinculado (si el usuario es un acceso creado para un empleado).
  employeeId:   { type: Number, default: null, index: true },
  security: {
    loginAttempts:      { type: Number, default: 0 },
    lastLockedAt:       { type: Date, default: null },
    lockedUntil:        { type: Date, default: null },
    lastLoginAt:        { type: Date, default: null },
    mustChangePassword: { type: Boolean, default: false },
    passwordResetToken: { type: String, default: null, select: false },
    passwordResetExpires: { type: Date, default: null, select: false },
  },
  // Código de un solo uso para activar la cuenta. El hash nunca se expone.
  emailVerification: {
    codeHash:  { type: String, default: null, select: false },
    expiresAt: { type: Date, default: null },
    attempts:  { type: Number, default: 0 },
    lastSentAt: { type: Date, default: null },
    verifiedAt: { type: Date, default: null },
  },
  // Consentimientos aceptados por el usuario. Términos y tratamiento de datos
  // son requisito para registrarse; el marketing es opcional e independiente.
  // El histórico completo (versiones, IP y user-agent) vive en
  // `foundation_legal_acceptances`.
  consents: {
    termsAndConditions: {
      accepted: { type: Boolean, default: false },
      acceptedAt: { type: Date, default: null },
    },
    personalDataProcessing: {
      accepted: { type: Boolean, default: false },
      acceptedAt: { type: Date, default: null },
    },
  },
  marketingConsent: { type: Boolean, default: false },
  marketingConsentUpdatedAt: { type: Date, default: null },
});

// Email único entre usuarios no eliminados. Parcial para permitir reutilizar el
// email de una cuenta dada de baja lógicamente, sin chocar con el borrado suave.
// Los índices parciales de MongoDB no admiten $ne; se listan los estados vigentes.
UserSchema.index(
  { email: 1 },
  {
    unique: true,
    partialFilterExpression: {
      recordStatus: {
        $in: [RECORD_STATUS.ACTIVE, RECORD_STATUS.INACTIVE, RECORD_STATUS.ARCHIVED],
      },
    },
  },
);
UserSchema.index({ recordStatus: 1, _id: 1 });

module.exports = mongoose.model('foundation_users', UserSchema, 'foundation_users');
