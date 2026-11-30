'use strict';

const { createValidator } = require('../internal');

const registerSchema = createValidator({
  fullName: { type: 'string', required: true, trim: true, minLength: 2, maxLength: 100 },
  companyName: { type: 'string', trim: true, maxLength: 100 },
  businessType: { type: 'string', enum: ['retail', 'restaurant'] },
  email: { type: 'email', required: true, trim: true, lowercase: true, maxLength: 254 },
  password: { type: 'string', required: true, minLength: 6, maxLength: 128 },
  // Token de Cloudflare Turnstile. Se valida en el motor de seguridad del
  // foundation; aquí solo se transporta sin persistirse.
  turnstileToken: { type: 'string', trim: true, maxLength: 2048 },
});

const loginSchema = createValidator({
  email: { type: 'email', required: true, trim: true, lowercase: true, maxLength: 254 },
  password: { type: 'string', required: true, minLength: 1, maxLength: 128 },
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
