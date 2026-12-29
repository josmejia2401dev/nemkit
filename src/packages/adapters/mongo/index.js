'use strict';

const { MongoClient } = require('./mongo-client');
const { applyPlatformSchema, RECORD_STATUS, platformFields } = require('./platform-schema');
const { MongoRepository } = require('./mongo-repository');
const { applyMongoTimeout, resolveDefaultQueryTimeoutMs } = require('./mongo-query');

module.exports = {
  MongoClient,
  applyPlatformSchema,
  RECORD_STATUS,
  platformFields,
  MongoRepository,
  applyMongoTimeout,
  resolveDefaultQueryTimeoutMs,
};
