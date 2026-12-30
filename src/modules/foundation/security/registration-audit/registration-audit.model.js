'use strict';

const { mongoose, applyPlatformSchema } = require('../../internal');
const {
  REGISTRATION_DECISIONS,
  REGISTRATION_DECISION,
  REGISTRATION_REASONS,
  AUDIT_EVENT,
  AUDIT_EVENT_TYPES,
  REVIEW_STATUS,
  REVIEW_STATUSES,
  BOT_SIGNALS,
} = require('../shared/security.constants');

/**
 * Auditoría inmutable de cada intento de registro o inicio de sesión.
 * No guarda tokens de Turnstile ni contraseñas.
 */
const RegistrationAuditSchema = applyPlatformSchema({
  // `registration`, `login` o `password_reset`. Documentos históricos sin este
  // campo se derivan por `requestPath` al leer/filtrar.
  eventType: { type: String, enum: AUDIT_EVENT_TYPES, default: AUDIT_EVENT.REGISTRATION, index: true },
  email: { type: String, trim: true, lowercase: true, default: '', maxlength: 254, index: true },
  emailDomain: { type: String, trim: true, lowercase: true, default: '', maxlength: 253, index: true },
  ip: { type: String, trim: true, default: null, maxlength: 64, index: true },
  subnet: { type: String, trim: true, default: null, maxlength: 80 },
  country: { type: String, trim: true, uppercase: true, default: null, maxlength: 2, index: true },
  countrySource: { type: String, trim: true, default: null, maxlength: 32 },
  userAgent: { type: String, trim: true, default: null, maxlength: 512 },
  requestPath: { type: String, trim: true, default: null, maxlength: 128 },
  requestId: { type: String, trim: true, default: null, maxlength: 128 },
  captchaRequired: { type: Boolean, default: false },
  captchaSuccess: { type: Boolean, default: false },
  captchaError: { type: String, trim: true, default: null, maxlength: 64 },
  decision: {
    type: String,
    enum: REGISTRATION_DECISIONS,
    required: true,
    default: REGISTRATION_DECISION.REJECTED,
    index: true,
  },
  reasonCode: { type: String, enum: REGISTRATION_REASONS, required: true, index: true },
  reasonDetail: { type: String, trim: true, default: '', maxlength: 500 },
  userId: { type: Number, default: null, index: true },
  // Bloqueo administrativo posterior al intento. `previousDecision` permite
  // restaurar la decisión original al desbloquear.
  blocked: { type: Boolean, default: false, index: true },
  blockedAt: { type: Date, default: null },
  blockedBy: { type: Number, default: null },
  blockNotes: { type: String, trim: true, default: '', maxlength: 300 },
  previousDecision: { type: String, enum: REGISTRATION_DECISIONS, default: null },
  previousReasonCode: { type: String, enum: REGISTRATION_REASONS, default: null },
  blockRefs: [{
    _id: false,
    kind: { type: String, enum: ['email', 'domain', 'ip', 'cidr'], required: true },
    blockId: { type: Number, required: true },
    value: { type: String, trim: true, required: true },
  }],
  // Flujo de trabajo del administrador: la evidencia no se reescribe, solo se
  // marca si ya fue revisada o descartada.
  reviewStatus: {
    type: String,
    enum: REVIEW_STATUSES,
    default: REVIEW_STATUS.PENDING,
    index: true,
  },
  reviewedBy: { type: Number, default: null },
  reviewedAt: { type: Date, default: null },
  reviewNotes: { type: String, trim: true, default: '', maxlength: 500 },
  // Señales que sugieren automatización (captcha fallido, rate limit, etc.).
  signals: [{ type: String, enum: BOT_SIGNALS }],
});

RegistrationAuditSchema.index({ createdAt: -1 });
RegistrationAuditSchema.index({ email: 1, createdAt: -1 });
RegistrationAuditSchema.index({ ip: 1, createdAt: -1 });
RegistrationAuditSchema.index({ decision: 1, createdAt: -1 });
RegistrationAuditSchema.index({ 'blockRefs.blockId': 1 });

module.exports = mongoose.model(
  'foundation_security_registrations',
  RegistrationAuditSchema,
  'foundation_security_registrations',
);
