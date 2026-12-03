'use strict';

const { BaseService } = require('../internal');
const { ContactsRepository } = require('./contacts.repository');

class ContactsService extends BaseService {
  constructor() {
    super(new ContactsRepository());
  }

  list(userId, query = {}) {
    return this.repository.list({ ...query, userId });
  }

  options(userId, query = {}) {
    return this.repository.options({ ...query, userId });
  }
}

module.exports = { contactsService: new ContactsService(), ContactsService };
