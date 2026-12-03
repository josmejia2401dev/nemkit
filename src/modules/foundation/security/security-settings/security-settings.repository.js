'use strict';

const { MongoRepository } = require('../../internal');
const SecuritySettings = require('./security-settings.model');

class SecuritySettingsRepository extends MongoRepository {
  constructor() {
    super(SecuritySettings);
  }

  findByKey(key) {
    return this.findOne({ key });
  }
}

module.exports = { SecuritySettingsRepository };
