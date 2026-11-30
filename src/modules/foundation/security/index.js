'use strict';

/** Superficie pública del motor de seguridad de registro. */
module.exports = {
  ...require('./security.constants'),
  ...require('./security.utils'),
  ...require('./security.config'),
  ...require('./request-context'),
  blockedEmailModel: require('./blocked-email.model'),
  blockedIpModel: require('./blocked-ip.model'),
  registrationAuditModel: require('./registration-audit.model'),
  blockedEmailService: require('./blocked-email.service').blockedEmailService,
  blockedIpService: require('./blocked-ip.service').blockedIpService,
  registrationAuditService: require('./registration-audit.service').registrationAuditService,
  registrationSecurity: require('./registration-security.service').registrationSecurity,
  rateLimitService: require('./rate-limit.service').rateLimitService,
  turnstileService: require('./turnstile.service').turnstileService,
  securityRoutes: require('./security.routes'),
};
