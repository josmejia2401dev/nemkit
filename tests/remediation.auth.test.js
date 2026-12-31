'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const silentLogger = { info() {}, warn() {}, error() {}, debug() {} };
const ENV = {
  NODE_ENV: 'test',
  JWT_SECRET: 'a'.repeat(64),
  JWT_REFRESH_SECRET: 'b'.repeat(64),
  JWT_EXPIRES_IN: '15m',
  JWT_REFRESH_EXPIRES_IN: '7d',
};
const { configureFoundation } = require('../src/modules/foundation/context');
configureFoundation({ env: ENV, logger: silentLogger, emailVerification: true });

const { hashPassword } = require('../src/packages/core/security/crypto');
const { hashCode } = require('../src/modules/foundation/auth-otp/otp.service');
const { AuthService, authService } = require('../src/modules/foundation/auth-users/auth-users.service');
const { authEmployeeService } = require('../src/modules/foundation/auth-employees/auth-employees.service');
const { usersService } = require('../src/modules/foundation/users/users.service');
const { employeesService } = require('../src/modules/foundation/employees/employees.service');
const { tokensService } = require('../src/modules/foundation/tokens/tokens.service');
const { TokensService } = require('../src/modules/foundation/tokens/tokens.service');
const { registrationSecurity: accessSecurity } = require('../src/modules/foundation/security/guards/registration-security.service');
const { blockedEmailService } = require('../src/modules/foundation/security/blocked-emails/blocked-emails.service');
const { blockedIpService } = require('../src/modules/foundation/security/blocked-ips/blocked-ips.service');
const { contactsService } = require('../src/modules/foundation/contacts/contacts.service');
const { cashWithdrawalsService } = require('../src/modules/foundation/cash-withdrawals/cash-withdrawals.service');
const { PlatformCompaniesService } = require('../src/modules/foundation/sys-companies/sys-companies.service');
const { deviceInfo } = require('../src/modules/foundation/auth-context');
const { ACCOUNT_TYPE } = require('../src/modules/foundation/foundation.constants');

function stub(entries, fn) {
  const originals = entries.map(([obj, key]) => [obj, key, obj[key]]);
  for (const [obj, key, value] of entries) obj[key] = value;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [obj, key, value] of originals) obj[key] = value;
    });
}

test('NK-002: contactos y retiros reciben el id de la empresa en sesión de empleado', async () => {
  const seen = {};
  await stub([
    [employeesService, 'resolveUserForAccount', async () => 3],
    [usersService, 'findById', async (id) => ({ id, recordStatus: 'active', businessType: 'retail', roles: ['ADMIN'] })],
    [contactsService, 'list', async (id) => { seen.contacts = id; return { data: [], pagination: {} }; }],
    [cashWithdrawalsService, 'list', async (id) => { seen.cash = id; return { data: [], pagination: {} }; }],
  ], async () => {
    const app = express();
    app.use((req, _res, next) => {
      req.user = { id: 7, userId: 3, employeeId: 7, type: 'employee', roles: ['SELLER'] };
      next();
    });
    app.use('/contacts', require('../src/modules/foundation/contacts/contacts.route'));
    app.use('/cash', require('../src/modules/foundation/cash-withdrawals/cash-withdrawals.route'));
    const server = app.listen(0);
    try {
      const { port } = server.address();
      assert.equal((await fetch(`http://127.0.0.1:${port}/contacts`)).status, 200);
      assert.equal((await fetch(`http://127.0.0.1:${port}/cash`)).status, 200);
      assert.deepEqual(seen, { contacts: 3, cash: 3 });
    } finally {
      server.close();
    }
  });
});

test('NK-003: refresh rechaza tokens de tipo cruzado o de otra sesión', async () => {
  const { getJwtManager } = require('../src/modules/foundation/context');
  const jwtManager = getJwtManager();
  await stub([
    [usersService, 'getById', async (id) => ({
      id, email: 'owner@x.com', recordStatus: 'active', emailVerified: true,
      roles: ['ADMIN'], userId: null, businessType: 'retail',
    })],
    [employeesService, 'findByIdWithPassword', async (id) => ({
      id, email: 'emp@x.com', recordStatus: 'active', status: 'active',
      role: 'ADMIN', userId: 3,
    })],
    [tokensService, 'validateSession', async (id) => ({ id, userId: 7 })],
    [tokensService, 'rotateSession', async () => ({ newSession: { id: 99 } })],
    [blockedEmailService, 'findBlocking', async () => null],
    [blockedIpService, 'findBlocking', async () => null],
  ], async () => {
    const employeeToken = jwtManager.signRefreshToken({ id: 7, type: 'employee' }, '55');
    await assert.rejects(
      () => authService.refresh(employeeToken, { ip: null }),
      (error) => error.statusCode === 401,
    );

    const userToken = jwtManager.signRefreshToken({ id: 7 }, '56');
    await assert.rejects(
      () => authEmployeeService.refresh(userToken, { ip: null }),
      (error) => error.statusCode === 401,
    );

    await stub([
      [tokensService, 'validateSession', async (id) => ({ id, userId: 99 })],
    ], async () => {
      const mismatch = jwtManager.signRefreshToken({ id: 7 }, '57');
      await assert.rejects(
        () => authService.refresh(mismatch, { ip: null }),
        (error) => error.statusCode === 401,
      );
    });
  });
});

test('NK-004: intentos fallidos concurrentes bloquean la cuenta', async () => {
  const passwordHash = await hashPassword('correct-password');
  let attempts = 0;
  let lock = null;
  await stub([
    [accessSecurity, 'assertAllowed', async () => ({ eventType: 'login' })],
    [accessSecurity, 'recordFailedLogin', async () => {}],
    [accessSecurity, 'recordAllowed', async () => {}],
    [usersService, 'findByEmail', async () => ({
      id: 42, email: 'user@x.com', roles: ['ADMIN'], recordStatus: 'active',
      emailVerified: true, passwordHash, security: { loginAttempts: 0 },
    })],
    [usersService, 'incrementLoginAttempts', async () => {
      attempts += 1;
      return { security: { loginAttempts: attempts } };
    }],
    [usersService, 'updateLoginSecurity', async (_id, data) => {
      if (data['security.lockedUntil']) lock = data;
      return {};
    }],
    [blockedEmailService, 'findBlocking', async () => null],
    [blockedIpService, 'findBlocking', async () => null],
  ], async () => {
    const service = new AuthService();
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => service.login('user@x.com', 'wrong-password', { ip: null })),
    );
    assert.equal(results.every((result) => result.status === 'rejected' && result.reason.statusCode === 401), true);
    assert.equal(attempts, 5);
    assert.ok(lock);
    assert.ok(lock['security.lockedUntil'] instanceof Date);
  });
});

test('NK-006: mas de cinco OTP erróneos concurrentes se rechazan al agotar intentos', async () => {
  let reserved = 0;
  await stub([
    [usersService, 'findByEmailWithVerification', async () => ({
      id: 77,
      email: 'otp@x.com',
      emailVerified: false,
      emailVerification: {
        codeHash: hashCode('123456'),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        attempts: 0,
      },
    })],
    [usersService, 'incrementVerificationAttempts', async (_id, max) => {
      if (reserved >= max) return false;
      reserved += 1;
      return true;
    }],
    [blockedEmailService, 'findBlocking', async () => null],
    [blockedIpService, 'findBlocking', async () => null],
  ], async () => {
    const service = new AuthService();
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () => service.verifyEmail('otp@x.com', '000000', { ip: null })),
    );
    const codes = results.map((result) => (result.status === 'rejected' ? result.reason.code : 'OK'));
    assert.equal(codes.filter((code) => code === 'OTP_INVALID').length, 5);
    assert.equal(codes.filter((code) => code === 'OTP_ATTEMPTS_EXCEEDED').length, 1);
    assert.equal(reserved, 5);
  });
});

test('NK-007: la rotación sin borrado previo falla y logout revoca el jti actual', async () => {
  const service = new TokensService();
  let deletes = 0;
  service.repository = {
    async findValidById(id) { return { id }; },
    async deleteById() { deletes += 1; return deletes === 1; },
    async deleteByUserAndAudience() { return true; },
    async create(data) { return { id: 99, ...data }; },
  };
  const first = await service.rotateSession(1, 7, 'web', {});
  assert.equal(first.newSession.id, 99);
  assert.equal(await service.rotateSession(1, 7, 'web', {}), null);

  let revoked = null;
  let byAudienceCalled = false;
  await stub([
    [tokensService, 'revokeSession', async (id) => { revoked = id; }],
    [tokensService, 'revokeByAudience', async () => { byAudienceCalled = true; }],
  ], async () => {
    await authService.logout(7, '55');
    assert.equal(revoked, '55');
    assert.equal(byAudienceCalled, false);
  });
});

test('NK-008: x-audience desconocida se normaliza a web', () => {
  const req = (audience) => ({
    headers: { 'x-audience': audience, 'user-agent': 'test-agent' },
    socket: { remoteAddress: '172.17.0.1' },
  });
  assert.equal(deviceInfo(req('foo')).audience, 'web');
  assert.equal(deviceInfo(req('app')).audience, 'app');
});

test('NK-014: cambiar estado o borrar empresa revoca sesiones', async () => {
  let revoked = 0;
  await stub([
    [usersService, 'getById', async () => ({
      id: 5, accountType: ACCOUNT_TYPE.COMPANY_OWNER, userId: 5, roles: ['ADMIN'],
    })],
    [usersService, 'changeStatus', async (_id, status) => ({ id: 5, recordStatus: status })],
    [usersService, 'softDelete', async () => ({ id: 5, recordStatus: 'deleted' })],
    [tokensService, 'revokeAllSessions', async () => { revoked += 1; }],
  ], async () => {
    const service = new PlatformCompaniesService();
    await service.changeStatus(5, 'inactive', 1);
    await service.remove(5, 1);
    assert.equal(revoked, 2);
  });
});
