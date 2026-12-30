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
  REGISTRATION_FAILED: 'REGISTRATION_FAILED',
  LOGIN_FAILED: 'LOGIN_FAILED',
  PASSWORD_RESET_FAILED: 'PASSWORD_RESET_FAILED',
});

const REGISTRATION_REASONS = Object.freeze(Object.values(REGISTRATION_REASON));

/** Origen del país reportado por el cliente (registro y telemetría opcional). */
const COUNTRY_SOURCE = Object.freeze({
  BROWSER_GEOLOCATION: 'browser-geolocation',
  BROWSER_LOCALE: 'browser-locale',
  BROWSER_TIMEZONE: 'browser-timezone',
  USER_SELECTION: 'user-selection',
  CLIENT: 'client',
});

const COUNTRY_SOURCES = Object.freeze(Object.values(COUNTRY_SOURCE));

/** Tipo de evento auditado. `login` agrupa login de empresa y de empleado. */
const AUDIT_EVENT = Object.freeze({
  REGISTRATION: 'registration',
  LOGIN: 'login',
  PASSWORD_RESET: 'password_reset',
});

const AUDIT_EVENT_TYPES = Object.freeze(Object.values(AUDIT_EVENT));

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
  BLOCKED: 'blocked',
  EMPTY_USER_AGENT: 'empty_user_agent',
  DISPOSABLE_EMAIL: 'disposable_email',
});

const BOT_SIGNALS = Object.freeze(Object.values(BOT_SIGNAL));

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
  AUDIT_EVENT,
  AUDIT_EVENT_TYPES,
  COUNTRY_SOURCE,
  COUNTRY_SOURCES,
  REVIEW_STATUS,
  REVIEW_STATUSES,
  BOT_SIGNAL,
  BOT_SIGNALS,
};
