'use strict';

const { MongoRepository } = require('../internal');
const { Payment } = require('./payments.model');

class PaymentsRepository extends MongoRepository {
  constructor() {
    super(Payment);
  }
}

module.exports = { PaymentsRepository };
