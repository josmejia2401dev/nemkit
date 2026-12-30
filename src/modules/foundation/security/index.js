'use strict';

/** Superficie pública del motor de seguridad de registro. */
module.exports = {
  ...require('./shared/security.constants'),
  ...require('./shared/security.utils'),
  ...require('./password/password-policy'),
  ...require('./config/security.config'),
  ...require('./security-country/security-country.catalog'),
  ...require('./shared/request-context'),
  passwordResetSecurity: require('./guards/password-reset-security').passwordResetSecurity,
  createRateLimiter: require('./guards/password-reset-security').createRateLimiter,
  blockedEmailModel: require('./blocked-emails/blocked-emails.model'),
  blockedIpModel: require('./blocked-ips/blocked-ips.model'),
  registrationAuditModel: require('./registration-audit/registration-audit.model'),
  geoIpModel: require('./geo-ips/geo-ips.model'),
  securityCountryModel: require('./security-country/security-country.model'),
  securityExceptionModel: require('./security-exceptions/security-exceptions.model'),
  blockedEmailService: require('./blocked-emails/blocked-emails.service').blockedEmailService,
  blockedIpService: require('./blocked-ips/blocked-ips.service').blockedIpService,
  registrationAuditService: require('./registration-audit/registration-audit.service').registrationAuditService,
  geoIpService: require('./geo-ips/geo-ips.service').geoIpService,
  securityCountryService: require('./security-country/security-country.service').securityCountryService,
  securityExceptionService: require('./security-exceptions/security-exceptions.service').securityExceptionService,
  registrationSecurity: require('./guards/registration-security.service').registrationSecurity,
  turnstileService: require('./guards/turnstile.service').turnstileService,
  securityRoutes: require('./security.routes'),
};
