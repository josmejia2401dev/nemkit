'use strict';

/** Superficie pública del motor de seguridad de registro. */
module.exports = {
  ...require('./security.constants'),
  ...require('./security.utils'),
  ...require('./security.config'),
  ...require('./security.countries'),
  ...require('./request-context'),
  blockedEmailModel: require('./blocked-emails/blocked-email.model'),
  blockedIpModel: require('./blocked-ips/blocked-ip.model'),
  registrationAuditModel: require('./registration-audit/registration-audit.model'),
  securitySettingsModel: require('./security-settings/security-settings.model'),
  securityCountryModel: require('./security-country/security-country.model'),
  securityAdminLogModel: require('./security-admin-log/security-admin-log.model'),
  securityExceptionModel: require('./security-exceptions/security-exception.model'),
  blockedEmailService: require('./blocked-emails/blocked-email.service').blockedEmailService,
  blockedIpService: require('./blocked-ips/blocked-ip.service').blockedIpService,
  registrationAuditService: require('./registration-audit/registration-audit.service').registrationAuditService,
  securitySettingsService: require('./security-settings/security-settings.service').securitySettingsService,
  securityCountryService: require('./security-country/security-country.service').securityCountryService,
  securityAdminLogService: require('./security-admin-log/security-admin-log.service').securityAdminLogService,
  securityExceptionService: require('./security-exceptions/security-exception.service').securityExceptionService,
  registrationSecurity: require('./registration-security.service').registrationSecurity,
  rateLimitService: require('./rate-limit.service').rateLimitService,
  turnstileService: require('./turnstile.service').turnstileService,
  securityRoutes: require('./security.route'),
};
