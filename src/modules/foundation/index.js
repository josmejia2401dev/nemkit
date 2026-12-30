'use strict';

const { configureFoundation, isConfigured, getContext, getPushConfig } = require('./context');
const {
  LIMIT_PERIOD,
  BUSINESS_TIMEZONE,
  PLANS,
  DEFAULT_PLAN,
  LIMIT_LABELS,
} = require('./foundation.constants');
const { ACCOUNT_TYPE, ACCOUNT_TYPES } = require('./foundation.constants');
const { paginationOptions, escapeRegex } = require('./query.utils');
const { assertTurnstileConfigured } = require('./security/config/security.config');

const constants = Object.freeze({
  LIMIT_PERIOD,
  BUSINESS_TIMEZONE,
  PLANS,
  DEFAULT_PLAN,
  LIMIT_LABELS,
  ACCOUNT_TYPE,
  ACCOUNT_TYPES,
});

/**
 * Builds the foundation surface for the implementing project.
 *
 * Does NOT start a server, does NOT connect to Mongo and does NOT read `.env`.
 * All project dependencies (env, logger, counters, metrics, plans) are injected.
 *
 * @param {Object} options — see configureFoundation()
 * @returns {{ router: import('express').Router, models: Object, services: Object, middlewares: Object, seedAdmin: Function, seedSecurityCountries: Function, seedSteps: Array, syncIndexes: Function, constants: Object }}
 */
function createFoundation(options = {}) {
  configureFoundation(options);
  assertTurnstileConfigured();

  const localPush = getPushConfig().mode === 'local';

  // Loaded lazily: models/services read the injected context at require time.
  const models = {
    User: require('./users/users.model'),
    Token: require('./tokens/tokens.model'),
    Employee: require('./employees/employees.model'),
    Customer: require('./customers/customers.model'),
    Supplier: require('./suppliers/suppliers.model'),
    CashWithdrawal: require('./cash-withdrawals/cash-withdrawals.model'),
    Payment: require('./payments/payments.model').Payment,
    Feedback: require('./feedback/feedback.model').Feedback,
    BlockedEmail: require('./security/blocked-emails/blocked-emails.model'),
    BlockedIp: require('./security/blocked-ips/blocked-ips.model'),
    RegistrationAudit: require('./security/registration-audit/registration-audit.model'),
    GeoIp: require('./security/geo-ips/geo-ips.model'),
    SecurityCountry: require('./security/security-country/security-country.model'),
    SecurityException: require('./security/security-exceptions/security-exceptions.model'),
    LegalAcceptance: require('./legal/legal.model'),
    ...(localPush ? {
      PushDevice: require('./push/push.model').PushDevice,
      PushCampaign: require('./push/push.model').PushCampaign,
      PushDelivery: require('./push/push.model').PushDelivery,
      PushRead: require('./push/push.model').PushRead,
    } : {}),
  };

  const services = {
    users: require('./users/users.service').usersService,
    employees: require('./employees/employees.service').employeesService,
    customers: require('./customers/customers.service').customersService,
    suppliers: require('./suppliers/suppliers.service').suppliersService,
    contacts: require('./contacts/contacts.service').contactsService,
    cashWithdrawals: require('./cash-withdrawals/cash-withdrawals.service').cashWithdrawalsService,
    payments: require('./payments/payments.service').paymentsService,
    tokens: require('./tokens/tokens.service').tokensService,
    limits: require('./limits/limits.service').limitsService,
    feedback: require('./feedback/feedback.service').feedbackService,
    auth: require('./auth-users/auth-users.service').authService,
    authEmployee: require('./auth-employees/auth-employees.service').authEmployeeService,
    usersProfile: require('./users-profile/users-profile.service').profileService,
    employeesProfile: require('./employees-profile/employees-profile.service').employeesProfileService,
    sysOverview: require('./sys-overview/sys-overview.service').platformOverviewService,
    sysCompanies: require('./sys-companies/sys-companies.service').platformCompaniesService,
    sysUsers: require('./sys-users/sys-users.service').platformUsersService,
    sysEmployees: require('./sys-employees/sys-employees.service').platformEmployeesService,
    blockedEmails: require('./security/blocked-emails/blocked-emails.service').blockedEmailService,
    blockedIps: require('./security/blocked-ips/blocked-ips.service').blockedIpService,
    registrationAudit: require('./security/registration-audit/registration-audit.service').registrationAuditService,
    geoIps: require('./security/geo-ips/geo-ips.service').geoIpService,
    registrationSecurity: require('./security/guards/registration-security.service').registrationSecurity,
    passwordResetSecurity: require('./security/guards/password-reset-security').passwordResetSecurity,
    securityCountries: require('./security/security-country/security-country.service').securityCountryService,
    securityExceptions: require('./security/security-exceptions/security-exceptions.service').securityExceptionService,
    legal: require('./legal/legal.service').legalService,
    ...(localPush ? { push: require('./push/push.service').pushService } : {}),
  };

  const middlewares = {
    ...require('./middlewares/auth.middleware'),
    ...require('./middlewares/users.middleware'),
    ...require('./middlewares/employees.middleware'),
    ...require('./middlewares/sys.middleware'),
    ...require('./middlewares/authorize.middleware'),
  };

  const router = require('./routes/foundation.routes');
  const seedAdmin = require('./seeds/admin-seed').seedAdminUser;
  const seedSecurityCountries = require('./seeds/security-country-seed').seedSecurityCountries;
  const seedSteps = require('./seeds/builtin-seeds').createFoundationSeedSteps();

  const syncIndexes = async () => {
    for (const model of Object.values(models)) {
      await model.syncIndexes();
    }
  };

  return {
    router,
    models,
    services,
    middlewares,
    seedAdmin,
    seedSecurityCountries,
    seedSteps,
    syncIndexes,
    constants,
    paginationOptions,
    escapeRegex,
  };
}

module.exports = {
  createFoundation,
  configureFoundation,
  isConfigured,
  getContext,
  constants,
  paginationOptions,
  escapeRegex,
};
