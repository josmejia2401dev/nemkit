'use strict';

const { mongoose, applyPlatformSchema } = require('../internal');
const { LEGAL_DOCUMENT_TYPES } = require('./legal.constants');

/**
 * Evidencia de aceptación de los documentos legales. Es un registro de auditoría
 * inmutable: nunca se actualiza, cada consentimiento genera una fila nueva con
 * la versión aceptada, la fecha y el contexto técnico de la solicitud.
 *
 * La copia resumida vive en `foundation_users.consents`; esta colección es el
 * histórico completo (incluye cambios posteriores del consentimiento de
 * marketing, marcados con `source: 'consent-update'`).
 */
const LegalAcceptanceSchema = applyPlatformSchema({
  userId: { type: Number, required: true, index: true },
  termsVersion: { type: String, required: true, maxlength: 32 },
  privacyVersion: { type: String, required: true, maxlength: 32 },
  acceptedAt: { type: Date, required: true },
  documentTypes: [{ type: String, enum: LEGAL_DOCUMENT_TYPES }],
  // Autorización opcional e independiente de marketing.
  marketingConsent: { type: Boolean, default: false },
  marketingConsentAt: { type: Date, default: null },
  ip: { type: String, default: null, maxlength: 64 },
  userAgent: { type: String, default: null, maxlength: 512 },
  source: { type: String, default: 'register', maxlength: 32 },
});

LegalAcceptanceSchema.index({ userId: 1, acceptedAt: -1 });
LegalAcceptanceSchema.index({ termsVersion: 1, privacyVersion: 1 });

module.exports = mongoose.model(
  'foundation_legal_acceptances',
  LegalAcceptanceSchema,
  'foundation_legal_acceptances',
);
