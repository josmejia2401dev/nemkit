'use strict';

const { createValidator, PATTERNS } = require('../internal');
const { LEGAL_ACCEPTANCE_REQUIRED_MESSAGE } = require('../legal/legal.constants');

// El registro público es para empresas y personas adultas responsables:
// solo cédula de ciudadanía o NIT. Los empleados conservan sus propios tipos.
const DOCUMENT_TYPES = ['CC', 'NIT'];

const registerSchema = createValidator({
  fullName: { type: 'string', required: true, trim: true, minLength: 2, maxLength: 100 },
  // Contacto e identificación obligatorios: se imprimen en el comprobante de venta.
  phone: {
    type: 'string',
    required: true,
    trim: true,
    minLength: 7,
    maxLength: 20,
    pattern: PATTERNS.PHONE,
    message: 'Ingresa un número de celular válido (entre 7 y 20 dígitos)',
  },
  documentType: {
    type: 'string',
    required: true,
    enum: DOCUMENT_TYPES,
    message: 'Selecciona un tipo de identificación válido',
  },
  documentNumber: {
    type: 'string',
    required: true,
    trim: true,
    uppercase: true,
    minLength: 4,
    maxLength: 40,
    pattern: /^[0-9A-Z.\-]+$/,
    message: 'Ingresa un número de identificación válido (mínimo 4 caracteres)',
  },
  companyName: { type: 'string', trim: true, maxLength: 100 },
  businessType: { type: 'string', enum: ['retail', 'restaurant'] },
  email: { type: 'email', required: true, trim: true, lowercase: true, maxLength: 254 },
  password: { type: 'string', required: true, minLength: 6, maxLength: 128 },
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
});

const loginSchema = createValidator({
  email: { type: 'email', required: true, trim: true, lowercase: true, maxLength: 254 },
  password: { type: 'string', required: true, minLength: 1, maxLength: 128 },
  // Token de Cloudflare Turnstile. La capa de seguridad lo exige igual que en
  // el registro; aquí solo se transporta sin persistirse.
  turnstileToken: { type: 'string', trim: true, maxLength: 2048 },
});

const refreshSchema = createValidator({
  refreshToken: { type: 'string', required: true, trim: true, minLength: 1, maxLength: 4096 },
});

const forgotPasswordSchema = createValidator({
  email: { type: 'email', required: true, trim: true, lowercase: true, maxLength: 254 },
});

const resetPasswordSchema = createValidator({
  token: { type: 'string', required: true, trim: true, minLength: 1, maxLength: 512 },
  newPassword: { type: 'string', required: true, minLength: 6, maxLength: 128 },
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
