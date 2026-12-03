'use strict';

const { mongoose, applyPlatformSchema } = require('../../internal');
const {
  GEO_MODES,
  GEO_UNKNOWN_ACTIONS,
  SECURITY_SETTINGS_KEY,
} = require('../security.constants');

/**
 * Configuración editable del motor de seguridad. Es un singleton: un solo
 * documento `key: "global"`. Solo guarda los valores que el administrador
 * sobrescribió; lo que falte se toma del entorno (`SECURITY_*`).
 *
 * Los campos no llevan `default` a propósito: un `null` explícito haría que
 * `overrides` pareciera poblado y el panel no podría distinguir entre "sin
 * sobrescritura" y "valor apagado".
 */
const SecuritySettingsSchema = applyPlatformSchema({
  key: { type: String, required: true, default: SECURITY_SETTINGS_KEY, maxlength: 32 },
  overrides: {
    registrationEnabled: { type: Boolean },
    captchaRequired: { type: Boolean },
    geo: {
      enabled: { type: Boolean },
      mode: { type: String, enum: GEO_MODES },
      unknownAction: { type: String, enum: GEO_UNKNOWN_ACTIONS },
    },
    rateLimit: {
      ip: { type: Number },
      email: { type: Number },
      subnet: { type: Number },
      windowMs: { type: Number },
    },
    auditRetentionDays: { type: Number },
  },
});

SecuritySettingsSchema.index({ key: 1 }, { unique: true });

module.exports = mongoose.model(
  'foundation_security_settings',
  SecuritySettingsSchema,
  'foundation_security_settings',
);
