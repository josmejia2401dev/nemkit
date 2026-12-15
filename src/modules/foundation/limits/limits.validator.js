'use strict';

const { HttpError } = require('../internal');
const { LIMIT_PERIOD } = require('../foundation.constants');

const PLAN_CODE_PATTERN = /^[a-z][a-z0-9_-]{0,31}$/;
const LIMIT_KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const MAX_LIMIT_VALUE = 1_000_000_000;
const DANGEROUS_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const PERIODS = new Set(Object.values(LIMIT_PERIOD));

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function catalogError(message) {
  return new Error(`Invalid plan catalog: ${message}`);
}

function assertSafeKey(key, field, label) {
  if (typeof key !== 'string' || !LABEL_PATTERN(label).test(key) || DANGEROUS_KEYS.has(key)) {
    throw catalogError(`${field} "${String(key)}" is invalid`);
  }
}

function LABEL_PATTERN(label) {
  return label === 'plan' ? PLAN_CODE_PATTERN : LIMIT_KEY_PATTERN;
}

function normalizeMax(value, field) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > MAX_LIMIT_VALUE) {
    throw catalogError(`${field} must be an integer between 0 and ${MAX_LIMIT_VALUE}`);
  }
  return value;
}

function normalizeLimitConfig(config, field) {
  if (!isPlainObject(config)) throw catalogError(`${field} must be an object`);
  const max = normalizeMax(config.max, `${field}.max`);
  if (!PERIODS.has(config.period)) {
    throw catalogError(`${field}.period must be one of: ${[...PERIODS].join(', ')}`);
  }
  return { max, period: config.period };
}

function normalizeKeyMap(raw, field, normalizeValue) {
  if (!isPlainObject(raw)) throw catalogError(`${field} must be an object`);
  const result = {};
  for (const [key, value] of Object.entries(raw)) {
    assertSafeKey(key, `${field} key`, field === 'limits' ? 'limit' : 'feature');
    result[key] = normalizeValue(value, `${field}.${key}`);
  }
  return result;
}

function normalizeFeatureValue(value, field) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0 || value > MAX_LIMIT_VALUE) {
      throw catalogError(`${field} must be a finite non-negative number`);
    }
    return value;
  }
  if (typeof value === 'string') {
    if (value.length > 256) throw catalogError(`${field} must be at most 256 characters`);
    return value;
  }
  throw catalogError(`${field} must be a number, boolean or string`);
}

/**
 * Valida, normaliza y congela el catálogo de planes del proyecto.
 * Se ejecuta una sola vez por catálogo y evita mutaciones o claves peligrosas.
 */
function normalizePlanCatalog(rawCatalog, defaultPlanCode = 'free') {
  if (!isPlainObject(rawCatalog)) throw catalogError('catalog must be an object');
  const entries = Object.entries(rawCatalog);
  if (!entries.length) throw catalogError('catalog must contain at least one plan');

  const catalog = {};
  for (const [key, rawPlan] of entries) {
    if (DANGEROUS_KEYS.has(key) || !PLAN_CODE_PATTERN.test(key)) {
      throw catalogError(`invalid plan code "${key}"`);
    }
    if (!isPlainObject(rawPlan)) throw catalogError(`plan "${key}" must be an object`);
    if (rawPlan.code !== key) throw catalogError(`plan "${key}" code must match its key`);
    if (typeof rawPlan.name !== 'string' || rawPlan.name.trim().length < 2 || rawPlan.name.trim().length > 80) {
      throw catalogError(`plan "${key}" name must be between 2 and 80 characters`);
    }
    if (typeof rawPlan.price !== 'number' || !Number.isFinite(rawPlan.price) || rawPlan.price < 0) {
      throw catalogError(`plan "${key}" price must be a finite non-negative number`);
    }
    if (typeof rawPlan.currency !== 'string' || !CURRENCY_PATTERN.test(rawPlan.currency)) {
      throw catalogError(`plan "${key}" currency must be a 3-letter uppercase code`);
    }
    if (rawPlan.description !== undefined && typeof rawPlan.description !== 'string') {
      throw catalogError(`plan "${key}" description must be a string`);
    }
    if (rawPlan.available !== undefined && typeof rawPlan.available !== 'boolean') {
      throw catalogError(`plan "${key}" available must be a boolean`);
    }

    const limits = normalizeKeyMap(rawPlan.limits, 'limits', normalizeLimitConfig);
    const caps = rawPlan.caps === undefined
      ? {}
      : normalizeKeyMap(rawPlan.caps, 'caps', normalizeMax);
    const features = rawPlan.features === undefined
      ? {}
      : normalizeKeyMap(rawPlan.features, 'features', normalizeFeatureValue);

    catalog[key] = Object.freeze({
      code: key,
      name: rawPlan.name.trim(),
      price: rawPlan.price,
      currency: rawPlan.currency,
      description: typeof rawPlan.description === 'string' ? rawPlan.description.trim() : '',
      available: rawPlan.available !== false,
      limits: Object.freeze(limits),
      caps: Object.freeze(caps),
      features: Object.freeze(features),
    });
  }

  if (!Object.prototype.hasOwnProperty.call(catalog, defaultPlanCode)) {
    throw catalogError(`default plan "${defaultPlanCode}" is missing`);
  }
  return Object.freeze(catalog);
}

/** Valida una clave de límite recibida por la API interna. */
function validateLimitKey(key) {
  if (typeof key !== 'string' || DANGEROUS_KEYS.has(key) || !LIMIT_KEY_PATTERN.test(key)) {
    throw new HttpError(400, 'Invalid limit key', { code: 'INVALID_LIMIT_KEY' });
  }
  return key;
}

/** Valida una cantidad entera de consumo/creación de límites. */
function validateLimitAmount(amount, field = 'amount', { allowZero = true } = {}) {
  const value = typeof amount === 'number' ? amount : Number(amount);
  const valid = Number.isSafeInteger(value)
    && value <= MAX_LIMIT_VALUE
    && (allowZero ? value >= 0 : value > 0);
  if (!valid) {
    throw new HttpError(
      400,
      `${field} must be a ${allowZero ? 'non-negative' : 'positive'} integer`,
      { code: 'INVALID_LIMIT_AMOUNT' },
    );
  }
  return value;
}

/** Valida un código de plan antes de buscarlo en el catálogo. */
function validatePlanCode(code) {
  if (typeof code !== 'string' || !PLAN_CODE_PATTERN.test(code)) return null;
  return code;
}

module.exports = {
  PLAN_CODE_PATTERN,
  LIMIT_KEY_PATTERN,
  MAX_LIMIT_VALUE,
  normalizePlanCatalog,
  validateLimitKey,
  validateLimitAmount,
  validatePlanCode,
};
