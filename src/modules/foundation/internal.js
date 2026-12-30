'use strict';

/**
 * Internal barrel for foundation modules.
 *
 * A published package must not require itself by name (`require('nemkit')`),
 * so foundation files import the toolkit groups through this relative barrel.
 */
const packages = require('../../packages');

module.exports = {
  express: require('express'),
  mongoose: require('mongoose'),
  jwt: require('jsonwebtoken'),
  ...packages.core,
  ...packages.data,
  ...packages.http,
  ...packages.security,
  ...packages.observability,
  ...packages.logs,
  ...packages.cache,
  ...packages.helpers,
  ...packages.validators,
  ...require('./security/password/password-policy'),
};
