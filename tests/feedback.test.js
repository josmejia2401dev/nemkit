'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { configureFoundation } = require('../src/modules/foundation/context');

const warnings = [];

configureFoundation({
  env: {},
  logger: {
    info() {},
    warn(...args) { warnings.push(args); },
    error() {},
    debug() {},
  },
});

const { usersService } = require('../src/modules/foundation/users/users.service');
const { FeedbackService } = require('../src/modules/foundation/feedback/feedback.service');

test('feedback registra warning y deja companyName vacío si falla resolver la empresa', async () => {
  const originalFindById = usersService.findById;
  usersService.findById = async () => {
    const error = new Error('db down');
    error.code = 'DB_DOWN';
    throw error;
  };
  warnings.length = 0;
  try {
    const service = new FeedbackService();
    service.repository = { create: async (data) => data };
    const result = await service.createForUser(
      { title: 'Bug title', description: 'Something broke' },
      { id: 5, userId: 9, fullName: 'Ana', email: 'ana@example.com', companyName: '' },
    );
    assert.equal(result.userSnapshot.companyName, '');
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0][0], 'feedback.company_resolve_failed');
    assert.deepEqual(warnings[0][1], {
      event: 'feedback.company_resolve_failed',
      userId: 9,
      errorCode: 'DB_DOWN',
      error: 'db down',
    });
  } finally {
    usersService.findById = originalFindById;
  }
});
