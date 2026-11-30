'use strict';

/**
 * Runtime context for the foundation module.
 *
 * Foundation is a library: it never reads a `.env`, never opens a Mongo
 * connection and never starts a server. The implementing project calls
 * `createFoundation({ env, logger, ... })` and foundation reads everything
 * from this context.
 */

const DEFAULT_ROLES = Object.freeze([
  'SUPERADMIN', 'ADMIN', 'USER', 'CASHIER', 'SELLER', 'COURIER', 'WAREHOUSE', 'WAITER', 'COOK',
]);

const DEFAULT_BUSINESS_TYPES = Object.freeze(['retail', 'restaurant']);

let state = null;
let jwtManager = null;

/**
 * Configures foundation with the implementing project dependencies.
 * Must be called before any foundation model, service or middleware is loaded.
 *
 * @param {Object} options
 * @param {Object} options.env — normalized env of the project (required)
 * @param {Object} options.logger — logger of the project (required)
 * @param {string[]} [options.roles] — roles accepted by the users model
 * @param {string[]} [options.businessTypes] — business types accepted by the users model
 * @param {Object} [options.plans] — plan catalog override
 * @param {Object<string, Function>} [options.counters] — total counters for limits
 * @param {Object<string, Function>} [options.metrics] — domain metrics for sys views
 * @param {string} [options.productName] — product name used in transactional emails
 * @param {{ sendEmail: Function }} [options.notifier] — email transport of the project
 * @param {boolean} [options.emailVerification=false] — require OTP to activate company accounts
 * @param {{ resolveCountry: Function }} [options.geolocation] — optional IP → country resolver
 * @returns {Object} configured context
 */
function configureFoundation(options = {}) {
  if (!options.env) {
    throw new Error('createFoundation requires options.env from the implementing project');
  }
  if (!options.logger) {
    throw new Error('createFoundation requires options.logger from the implementing project');
  }

  state = {
    env: options.env,
    logger: options.logger,
    roles: options.roles ?? DEFAULT_ROLES,
    businessTypes: options.businessTypes ?? DEFAULT_BUSINESS_TYPES,
    plans: options.plans ?? null,
    counters: options.counters ?? {},
    metrics: options.metrics ?? {},
    productName: options.productName ?? 'Nemkit',
    notifier: options.notifier ?? null,
    emailVerification: options.emailVerification === true,
    geolocation: options.geolocation ?? null,
  };

  jwtManager = null;
  return state;
}

function isConfigured() {
  return state !== null;
}

function getContext() {
  if (!state) {
    throw new Error('Foundation is not configured. Call createFoundation({ env, logger }) first.');
  }
  return state;
}

function getEnv() { return getContext().env; }
function getLogger() { return getContext().logger; }
function getRoles() { return getContext().roles; }
function getBusinessTypes() { return getContext().businessTypes; }
function getPlans() { return getContext().plans; }
function getCounters() { return getContext().counters; }
function getMetrics() { return getContext().metrics; }
function getProductName() { return getContext().productName; }
function getNotifier() { return getContext().notifier; }
function getGeolocation() { return getContext().geolocation; }
function isEmailVerificationEnabled() { return getContext().emailVerification === true; }

/**
 * Single JwtManager shared by auth services and the auth middleware.
 * Created lazily so the project env is always the one provided by the
 * implementing application.
 */
function getJwtManager() {
  if (!jwtManager) {
    const { JwtManager } = require('../security');
    const env = getEnv();
    jwtManager = new JwtManager({
      accessSecret: env.JWT_SECRET,
      refreshSecret: env.JWT_REFRESH_SECRET,
      accessExpiresIn: env.JWT_EXPIRES_IN,
      refreshExpiresIn: env.JWT_REFRESH_EXPIRES_IN,
    });
  }
  return jwtManager;
}

module.exports = {
  DEFAULT_ROLES,
  DEFAULT_BUSINESS_TYPES,
  configureFoundation,
  isConfigured,
  getContext,
  getEnv,
  getLogger,
  getRoles,
  getBusinessTypes,
  getPlans,
  getCounters,
  getMetrics,
  getProductName,
  getNotifier,
  getGeolocation,
  isEmailVerificationEnabled,
  getJwtManager,
};
