'use strict';

const { createValidator, validatePassword } = require('../internal');

const profileSchema = createValidator({
  // El correo electrónico es el identificador de la cuenta y no se edita aquí.
  name: { type: 'string', required: true, trim: true, minLength: 2, maxLength: 100 },
  phone: { type: 'string', trim: true, maxLength: 40 },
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
