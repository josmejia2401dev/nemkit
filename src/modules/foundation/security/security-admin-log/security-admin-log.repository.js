'use strict';

const { MongoRepository } = require('../../internal');
const SecurityAdminLog = require('./security-admin-log.model');

class SecurityAdminLogRepository extends MongoRepository {
  constructor() {
    super(SecurityAdminLog);
  }
}

module.exports = { SecurityAdminLogRepository };
