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

/** Excepciones de soporte; aceptan correo, dominio, IP o rango. */
const EXCEPTION_KINDS = Object.freeze(['email', 'domain', 'ip', 'cidr']);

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
  // Un intento vigente puede bloquearse después del registro. La decisión
  // original se conserva en `previousDecision` para poder desbloquearlo.
  BLOCKED: 'blocked',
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

/** Reglas por país: permitir o bloquear explícitamente. */
const COUNTRY_ACTION = Object.freeze({
  ALLOW: 'allow',
  BLOCK: 'block',
});

const COUNTRY_ACTIONS = Object.freeze(Object.values(COUNTRY_ACTION));

/** Modo global cuando el país no tiene una regla explícita. */
const GEO_MODE = Object.freeze({
  ALLOWLIST: 'allowlist',
  BLOCKLIST: 'blocklist',
});

const GEO_MODES = Object.freeze(Object.values(GEO_MODE));

const GEO_UNKNOWN_ACTION = Object.freeze({
  ALLOW: 'allow',
  REJECT: 'reject',
});

const GEO_UNKNOWN_ACTIONS = Object.freeze(Object.values(GEO_UNKNOWN_ACTION));

/** Documento único de configuración editable del motor. */
const SECURITY_SETTINGS_KEY = 'global';

/** Flujo de trabajo de los intentos de registro. */
const REVIEW_STATUS = Object.freeze({
  PENDING: 'pending',
  REVIEWED: 'reviewed',
  DISMISSED: 'dismissed',
});

const REVIEW_STATUSES = Object.freeze(Object.values(REVIEW_STATUS));

/** Señales que marcan un intento como automatizado o sospechoso. */
const BOT_SIGNAL = Object.freeze({
  CAPTCHA_FAILED: 'captcha_failed',
  RATE_LIMIT: 'rate_limit',
  BLOCKED: 'blocked',
  COUNTRY_BLOCKED: 'country_blocked',
  EMPTY_USER_AGENT: 'empty_user_agent',
  DISPOSABLE_EMAIL: 'disposable_email',
});

const BOT_SIGNALS = Object.freeze(Object.values(BOT_SIGNAL));

/** Acciones registradas en la bitácora del administrador. */
const ADMIN_ACTION = Object.freeze({
  SETTINGS_UPDATE: 'settings.update',
  SETTINGS_RESET: 'settings.reset',
  COUNTRY_CREATE: 'country.create',
  COUNTRY_UPDATE: 'country.update',
  COUNTRY_BULK: 'country.bulk',
  COUNTRY_DELETE: 'country.delete',
  BLOCKED_EMAIL_CREATE: 'blocked_email.create',
  BLOCKED_EMAIL_UPDATE: 'blocked_email.update',
  BLOCKED_EMAIL_DELETE: 'blocked_email.delete',
  BLOCKED_IP_CREATE: 'blocked_ip.create',
  BLOCKED_IP_UPDATE: 'blocked_ip.update',
  BLOCKED_IP_DELETE: 'blocked_ip.delete',
  ATTEMPT_REVIEW: 'attempt.review',
  ATTEMPT_BLOCK: 'attempt.block',
  ATTEMPT_UNBLOCK: 'attempt.unblock',
  EXCEPTION_CREATE: 'exception.create',
  EXCEPTION_UPDATE: 'exception.update',
  EXCEPTION_DELETE: 'exception.delete',
  ATTEMPT_BULK_BLOCK: 'attempt.bulk_block',
  ATTEMPT_PURGE: 'attempt.purge',
});

module.exports = {
  BLOCK_KIND,
  BLOCK_KINDS,
  IP_BLOCK_KIND,
  IP_BLOCK_KINDS,
  EXCEPTION_KINDS,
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
  COUNTRY_ACTION,
  COUNTRY_ACTIONS,
  GEO_MODE,
  GEO_MODES,
  GEO_UNKNOWN_ACTION,
  GEO_UNKNOWN_ACTIONS,
  SECURITY_SETTINGS_KEY,
  REVIEW_STATUS,
  REVIEW_STATUSES,
  BOT_SIGNAL,
  BOT_SIGNALS,
  ADMIN_ACTION,
};
