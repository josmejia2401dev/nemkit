'use strict';

/**
 * Toolkit facade grouped by capability.
 *
 * Preserves the historical groups consumed by `src/index.js` and
 * `src/modules/foundation/internal.js`, while the implementation lives under
 * `src/packages/{core,adapters,http}`.
 */

const { createApp } = require('./http/create-app');
const { createServer } = require('./http/create-server');
const { EnvLoader, loadEnv } = require('./core/env-loader');
const {
  MongoClient,
  applyPlatformSchema,
  RECORD_STATUS,
  platformFields,
  MongoRepository,
  applyMongoTimeout,
  resolveDefaultQueryTimeoutMs,
} = require('./adapters/mongo');
const { BaseRepository, BaseService } = require('./core/data');
const {
  JwtManager,
  isPublicIp,
  isTrustedProxy,
  isCloudflareIp,
  normalizeIpValue,
  forwardedChain,
  resolveClientIp,
  hashPassword,
  comparePassword,
  randomToken,
  sha256,
} = require('./core/security');
const { createAuthMiddleware, extractBearerToken } = require('./http/middlewares/auth-middleware');
const { createCorsMiddleware } = require('./http/middlewares/cors');
const { RateLimiter, createRateLimiter } = require('./http/middlewares/rate-limiter');
const { RequestContext, metricsRegistry, createMetricsRegistry } = require('./core/observability');
const { createRequestLogger } = require('./http/middlewares/request-logger');
const { createRequestTimeoutMiddleware } = require('./http/middlewares/request-timeout');
const { createDbResilienceMiddleware } = require('./http/middlewares/db-resilience');
const resilience = require('./core/resilience');
const http = require('./http');
const logs = require('./adapters/logger');
const cache = require('./adapters/cache');
const helpers = require('./core/helpers');
const validators = require('./core/validators');
const storage = require('./adapters/storage');
const queue = require('./adapters/queue');
const seeds = require('./adapters/seeds');
const events = require('./core/events');
const system = require('./adapters/system');
const fiscal = require('./core/fiscal');

const core = { createApp, createServer, EnvLoader, loadEnv, MongoClient };

const data = {
  applyPlatformSchema,
  RECORD_STATUS,
  platformFields,
  BaseRepository,
  MongoRepository,
  BaseService,
  applyMongoTimeout,
  resolveDefaultQueryTimeoutMs,
};

const security = {
  JwtManager,
  createAuthMiddleware,
  extractBearerToken,
  createCorsMiddleware,
  isPublicIp,
  isTrustedProxy,
  isCloudflareIp,
  normalizeIpValue,
  forwardedChain,
  resolveClientIp,
  hashPassword,
  comparePassword,
  randomToken,
  sha256,
  RateLimiter,
  createRateLimiter,
};

const observability = {
  RequestContext,
  createRequestLogger,
  metricsRegistry,
  createMetricsRegistry,
};

const resilienceGroup = {
  ...resilience,
  createRequestTimeoutMiddleware,
  createDbResilienceMiddleware,
};

module.exports = {
  core,
  data,
  http,
  security,
  observability,
  logs,
  cache,
  helpers,
  validators,
  storage,
  queue,
  seeds,
  events,
  system,
  resilience: resilienceGroup,
  fiscal,
};
