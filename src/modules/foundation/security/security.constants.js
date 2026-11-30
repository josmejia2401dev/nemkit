'use strict';

/** Códigos y catálogos del módulo de seguridad de registro. */

const BLOCK_KIND = Object.freeze({
  EMAIL: 'email',
  DOMAIN: 'domain',
});

const BLOCK_KINDS = Object.freeze(Object.values(BLOCK_KIND));

const IP_BLOCK_KIND = Object.freeze({
  IP: 'ip',
  CIDR: 'cidr',
});

const IP_BLOCK_KINDS = Object.freeze(Object.values(IP_BLOCK_KIND));

const BLOCK_STATUS = Object.freeze({
  ACTIVE: 'active',
  INACTIVE: 'inactive',
});

const BLOCK_STATUSES = Object.freeze(Object.values(BLOCK_STATUS));

const BLOCK_SOURCE = Object.freeze({
  SEED: 'seed',
  MANUAL: 'manual',
  IMPORT: 'import',
});

const BLOCK_SOURCES = Object.freeze(Object.values(BLOCK_SOURCE));

const BLOCK_REASON = Object.freeze({
  DISPOSABLE: 'disposable',
  ABUSE: 'abuse',
  BOT: 'bot',
  FRAUD: 'fraud',
  MANUAL: 'manual',
  IMPORT: 'import',
});

const BLOCK_REASONS = Object.freeze(Object.values(BLOCK_REASON));

const REGISTRATION_DECISION = Object.freeze({
  ALLOWED: 'allowed',
  REJECTED: 'rejected',
});

const REGISTRATION_DECISIONS = Object.freeze(Object.values(REGISTRATION_DECISION));

const REGISTRATION_REASON = Object.freeze({
  OK: 'OK',
  IP_BLOCKED: 'IP_BLOCKED',
  EMAIL_BLOCKED: 'EMAIL_BLOCKED',
  DOMAIN_BLOCKED: 'DOMAIN_BLOCKED',
  COUNTRY_NOT_ALLOWED: 'COUNTRY_NOT_ALLOWED',
  COUNTRY_UNKNOWN: 'COUNTRY_UNKNOWN',
  CAPTCHA_REQUIRED: 'CAPTCHA_REQUIRED',
  CAPTCHA_FAILED: 'CAPTCHA_FAILED',
  RATE_LIMIT_IP: 'RATE_LIMIT_IP',
  RATE_LIMIT_EMAIL: 'RATE_LIMIT_EMAIL',
  RATE_LIMIT_SUBNET: 'RATE_LIMIT_SUBNET',
  REGISTRATION_FAILED: 'REGISTRATION_FAILED',
});

const REGISTRATION_REASONS = Object.freeze(Object.values(REGISTRATION_REASON));

module.exports = {
  BLOCK_KIND,
  BLOCK_KINDS,
  IP_BLOCK_KIND,
  IP_BLOCK_KINDS,
  BLOCK_STATUS,
  BLOCK_STATUSES,
  BLOCK_SOURCE,
  BLOCK_SOURCES,
  BLOCK_REASON,
  BLOCK_REASONS,
  REGISTRATION_DECISION,
  REGISTRATION_DECISIONS,
  REGISTRATION_REASON,
  REGISTRATION_REASONS,
};
