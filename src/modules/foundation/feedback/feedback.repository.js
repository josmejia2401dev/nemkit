'use strict';

const { MongoRepository } = require('../internal');
const { Feedback } = require('./feedback.model');

class FeedbackRepository extends MongoRepository {
  constructor() {
    super(Feedback);
  }
}

module.exports = { FeedbackRepository };
