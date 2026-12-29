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

const DEFAULT_PUSH_CONFIG = Object.freeze({
  mode: 'local',
  transport: 'webpush',
  vapidPublicKey: '',
  vapidPrivateKey: '',
  vapidSubject: '',
  ttlSeconds: 86_400,
  urgency: 'normal',
  onlineThresholdMs: 180_000,
  heartbeatIntervalMs: 60_000,
  timeoutMs: 10_000,
  concurrency: 8,
});

function clampInt(value, fallback, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(num)));
}

/**
 * Normaliza la configuración de Web Push desde las opciones del proyecto o,
 * como respaldo, desde las variables de entorno estándar.
 */
function normalizePushConfig(push = {}, env = {}) {
  const source = push && typeof push === 'object' ? push : {};
  const pick = (key, envKey) => source[key] ?? env[envKey];
  const mode = String(pick('mode', 'PUSH_MODE') ?? 'local').trim().toLowerCase();
  const urgency = String(pick('urgency', 'PUSH_URGENCY') ?? 'normal').trim().toLowerCase();
  const transport = String(pick('transport', 'PUSH_TRANSPORT') ?? 'webpush').trim().toLowerCase();
  const vapidPublicKey = String(pick('vapidPublicKey', 'VAPID_PUBLIC_KEY') ?? '').trim();
  const vapidPrivateKey = String(pick('vapidPrivateKey', 'VAPID_PRIVATE_KEY') ?? '').trim();
  const vapidSubject = String(pick('vapidSubject', 'VAPID_SUBJECT') ?? '').trim();

  return Object.freeze({
    mode: mode === 'external' ? 'external' : 'local',
    transport: transport === 'mock' ? 'mock' : 'webpush',
    vapidPublicKey,
    vapidPrivateKey,
    vapidSubject,
    enabled: Boolean(vapidPublicKey && vapidPrivateKey && vapidSubject),
    ttlSeconds: clampInt(pick('ttlSeconds', 'PUSH_TTL_SECONDS'), DEFAULT_PUSH_CONFIG.ttlSeconds, 0, 2_419_200),
    urgency: ['very-low', 'low', 'normal', 'high'].includes(urgency) ? urgency : DEFAULT_PUSH_CONFIG.urgency,
    onlineThresholdMs: clampInt(pick('onlineThresholdMs', 'PUSH_ONLINE_THRESHOLD_MS'), DEFAULT_PUSH_CONFIG.onlineThresholdMs, 60_000, 3_600_000),
    heartbeatIntervalMs: clampInt(pick('heartbeatIntervalMs', 'PUSH_HEARTBEAT_INTERVAL_MS'), DEFAULT_PUSH_CONFIG.heartbeatIntervalMs, 15_000, 300_000),
    timeoutMs: clampInt(pick('timeoutMs', 'PUSH_TIMEOUT_MS'), DEFAULT_PUSH_CONFIG.timeoutMs, 1_000, 30_000),
    concurrency: clampInt(pick('concurrency', 'PUSH_CONCURRENCY'), DEFAULT_PUSH_CONFIG.concurrency, 1, 25),
  });
}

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
    push: normalizePushConfig(options.push, options.env),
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
function getPushConfig() { return getContext().push; }
function isEmailVerificationEnabled() { return getContext().emailVerification === true; }

/**
 * Single JwtManager shared by auth services and the auth middleware.
 * Created lazily so the project env is always the one provided by the
 * implementing application.
 */
function getJwtManager() {
  if (!jwtManager) {
    const { JwtManager } = require('../../packages/core/security');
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
  DEFAULT_PUSH_CONFIG,
  normalizePushConfig,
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
  getPushConfig,
  isEmailVerificationEnabled,
  getJwtManager,
};
