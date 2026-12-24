'use strict';

/**
 * Internal barrel for foundation modules.
 *
 * A published package must not require itself by name (`require('nemkit')`),
 * so foundation files import the sibling modules through this relative barrel.
 */
module.exports = {
  express: require('express'),
  mongoose: require('mongoose'),
  jwt: require('jsonwebtoken'),
  ...require('../core'),
  ...require('../data'),
  ...require('../http'),
  ...require('../security'),
  ...require('../observability'),
  ...require('../logger'),
  ...require('../cache'),
  ...require('../helpers'),
  ...require('../validators'),
  ...require('./security/password-policy'),
};
