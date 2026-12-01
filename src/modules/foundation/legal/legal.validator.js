'use strict';

const { createValidator } = require('../internal');

const marketingConsentSchema = createValidator({
  marketingConsent: { type: 'boolean', required: true },
});

module.exports = { marketingConsentSchema };
