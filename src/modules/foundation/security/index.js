'use strict';

/** Superficie pública del motor de seguridad de registro. */
module.exports = {
  ...require('./security.constants'),
  ...require('./security.utils'),
  ...require('./security.utils'),
  ...require('./password-policy'),
  ...require('./security.config'),
  ...require('./security.countries'),
  ...require('./request-context'),
  passwordResetSecurity: require('./password-reset-security').passwordResetSecurity,
  createRateLimiter: require('./password-reset-security').createRateLimiter,
  blockedEmailModel: require('./blocked-emails/blocked-email.model'),
  blockedIpModel: require('./blocked-ips/blocked-ip.model'),
  registrationAuditModel: require('./registration-audit/registration-audit.model'),
  securityCountryModel: require('./security-country/security-country.model'),
  securityExceptionModel: require('./security-exceptions/security-exception.model'),
  blockedEmailService: require('./blocked-emails/blocked-email.service').blockedEmailService,
  blockedIpService: require('./blocked-ips/blocked-ip.service').blockedIpService,
  registrationAuditService: require('./registration-audit/registration-audit.service').registrationAuditService,
  securityCountryService: require('./security-country/security-country.service').securityCountryService,
  securityExceptionService: require('./security-exceptions/security-exception.service').securityExceptionService,
  registrationSecurity: require('./registration-security.service').registrationSecurity,
  turnstileService: require('./turnstile.service').turnstileService,
  securityRoutes: require('./security.route'),
};
