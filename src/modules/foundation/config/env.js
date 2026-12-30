'use strict';

const path = require('path');
const { loadEnv } = require('../../../packages/core/env-loader');

/**
 * Fallback env loader for projects that do not have their own config module.
 *
 * The recommended flow is always to pass the project `env` to
 * `createFoundation({ env, logger })`. This helper reads `.env` from the
 * implementing project's working directory, never from nemkit itself.
 */
function loadFoundationEnv(options = {}) {
  return loadEnv({
    NODE_ENV: { default: 'development' },
    JWT_SECRET: { required: true },
    JWT_EXPIRES_IN: { default: '30m' },
    JWT_REFRESH_SECRET: { required: true },
    JWT_REFRESH_EXPIRES_IN: { default: '7d' },
    ADMIN_EMAIL: { required: true },
    ADMIN_PASSWORD: { required: true },
    ADMIN_FULLNAME: { required: true },
    GEO_OBSERVATION_TTL_DAYS: { type: "number", default: 90 },
    TURNSTILE_VERIFY_URL: { default: '' },
  }, {
    path: options.path ?? process.cwd(),
    environment: options.environment ?? process.env.NODE_ENV ?? 'development',
    requireFile: options.requireFile ?? false,
  });
}

module.exports = { loadFoundationEnv };
