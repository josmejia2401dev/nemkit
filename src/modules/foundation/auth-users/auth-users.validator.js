'use strict';

const { createValidator, PATTERNS, validatePassword } = require('../internal');
const { LEGAL_ACCEPTANCE_REQUIRED_MESSAGE } = require('../legal/legal.constants');
const { COUNTRY_SOURCES } = require('../security/shared/security.constants');

/**
 * Señales geográficas opcionales enviadas por el frontend. En registro el país
 * es obligatorio a nivel de regla de seguridad; en login/recuperación es solo
 * telemetría para la geocerca propia.
 */
const countryField = {
  type: 'string',
  trim: true,
  uppercase: true,
  minLength: 2,
  maxLength: 2,
  pattern: /^[A-Z]{2}$/,
};

const telemetryFields = {
  country: countryField,
  countrySource: { type: 'string', trim: true, enum: COUNTRY_SOURCES },
  region: { type: 'string', trim: true, maxLength: 120 },
  locale: { type: 'string', trim: true, maxLength: 35 },
  timezone: { type: 'string', trim: true, maxLength: 64 },
};

const registerSchema = createValidator({
  fullName: { type: 'string', required: true, trim: true, minLength: 2, maxLength: 100 },
  // Contacto obligatorio. Los datos de identificación/fiscales se completan
  // después desde el perfil para mantener el registro simple.
  phone: {
    type: 'string',
    required: true,
    trim: true,
    minLength: 7,
    maxLength: 20,
    pattern: PATTERNS.PHONE,
    message: 'Ingresa un número de celular válido (entre 7 y 20 dígitos)',
  },
  companyName: { type: 'string', trim: true, maxLength: 100 },
  businessType: { type: 'string', enum: ['retail', 'restaurant'] },
  email: { type: 'email', required: true, trim: true, lowercase: true, maxLength: 254 },
  password: {
    type: 'string',
    required: true,
    maxLength: 128,
    custom: (value, _field, data) => validatePassword(value, {
      email: data?.email,
      fullName: data?.fullName,
    }),
  },
  // Token de Cloudflare Turnstile. Se valida en el motor de seguridad del
  // foundation; aquí solo se transporta sin persistirse.
  turnstileToken: { type: 'string', trim: true, maxLength: 2048 },
  // Aceptación obligatoria de Términos y Política de Datos (Ley 1581 de 2012).
  // El mensaje se devuelve tal cual para que el usuario sepa qué falta.
  acceptedTerms: {
    type: 'boolean',
    required: true,
    message: LEGAL_ACCEPTANCE_REQUIRED_MESSAGE,
    custom: (value) => (value === true ? null : LEGAL_ACCEPTANCE_REQUIRED_MESSAGE),
  },
  // Versión leída por el cliente. Si llega desactualizada, el servicio responde
  // 409 para que el usuario vuelva a leer el documento.
  termsVersion: { type: 'string', trim: true, maxLength: 32 },
  privacyVersion: { type: 'string', trim: true, maxLength: 32 },
  // Autorización opcional e independiente de comunicaciones comerciales.
  marketingConsent: { type: 'boolean', default: false },
  ...telemetryFields,
});

const loginSchema = createValidator({
  email: { type: 'email', required: true, trim: true, lowercase: true, maxLength: 254 },
  password: { type: 'string', required: true, minLength: 1, maxLength: 128 },
  // Token de Cloudflare Turnstile. La capa de seguridad lo exige igual que en
  // el registro; aquí solo se transporta sin persistirse.
  turnstileToken: { type: 'string', trim: true, maxLength: 2048 },
  ...telemetryFields,
});

const refreshSchema = createValidator({
  refreshToken: { type: 'string', trim: true, minLength: 1, maxLength: 4096 },
});

const forgotPasswordSchema = createValidator({
  email: { type: 'email', required: true, trim: true, lowercase: true, maxLength: 254 },
  turnstileToken: { type: 'string', trim: true, maxLength: 2048 },
  ...telemetryFields,
});

const resetPasswordSchema = createValidator({
  token: { type: 'string', required: true, trim: true, minLength: 1, maxLength: 512 },
  newPassword: {
    type: 'string',
    required: true,
    maxLength: 128,
    custom: (value) => validatePassword(value),
  },
  turnstileToken: { type: 'string', trim: true, maxLength: 2048 },
  ...telemetryFields,
});

const verifyEmailSchema = createValidator({
  email: { type: 'email', required: true, trim: true, lowercase: true, maxLength: 254 },
  code: { type: 'string', required: true, trim: true, minLength: 4, maxLength: 8, pattern: '^\\d{4,8}$' },
});

const resendVerificationSchema = createValidator({
  email: { type: 'email', required: true, trim: true, lowercase: true, maxLength: 254 },
});

module.exports = {
  registerSchema,
  loginSchema,
  refreshSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  resendVerificationSchema,
};
