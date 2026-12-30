'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  auditEventTypeFromPath,
  resolveAuditEventType,
} = require('../src/modules/foundation/security/shared/security.utils');
const { attemptPurgeSchema } = require('../src/modules/foundation/security/registration-audit/registration-audit.validator');
const { RegistrationAuditService } = require('../src/modules/foundation/security/registration-audit/registration-audit.service');

test('los intentos se clasifican como registro, login o recuperación derivando rutas históricas', () => {
  assert.equal(auditEventTypeFromPath('/foundation/auth/users/register'), 'registration');
  assert.equal(auditEventTypeFromPath('/foundation/auth/users/login'), 'login');
  assert.equal(auditEventTypeFromPath('/foundation/auth/employees/login'), 'login');
  assert.equal(auditEventTypeFromPath('/foundation/auth/users/forgot-password'), 'password_reset');
  assert.equal(auditEventTypeFromPath('/foundation/auth/users/reset-password'), 'password_reset');
  assert.equal(auditEventTypeFromPath('/foundation/auth/employees/forgot-password'), 'password_reset');
  assert.equal(auditEventTypeFromPath('/foundation/auth/employees/reset-password'), 'password_reset');
  assert.equal(auditEventTypeFromPath(null), 'registration');
  assert.equal(resolveAuditEventType('login', '/foundation/auth/users/register'), 'login');
  assert.equal(resolveAuditEventType('password_reset', '/foundation/auth/users/forgot-password'), 'password_reset');
  assert.equal(resolveAuditEventType('bogus', '/foundation/auth/users/login'), 'login');
  assert.equal(resolveAuditEventType(undefined, '/foundation/auth/users/register'), 'registration');
});

test('el esquema de purga valida ids, all y olderThanDays', () => {
  assert.equal(attemptPurgeSchema.validate({ ids: [1, 2] }).valid, true);
  assert.equal(attemptPurgeSchema.validate({ all: true }).valid, true);
  assert.equal(attemptPurgeSchema.validate({ olderThanDays: 30 }).valid, true);
  for (const payload of [{ olderThanDays: 0 }, { olderThanDays: 3651 }, { olderThanDays: 1.5 }]) {
    assert.equal(attemptPurgeSchema.validate(payload).valid, false, JSON.stringify(payload));
  }
});

test('la purga aplica un modo exclusivo y calcula el corte por antigüedad', async () => {
  const service = new RegistrationAuditService();
  let captured = null;
  service.repository = {
    purge: async (filter) => {
      captured = filter;
      return { deleted: 4 };
    },
  };

  assert.deepEqual(await service.purge({ ids: [11, 12] }), { deleted: 4 });
  assert.deepEqual(captured, { _id: { $in: [11, 12] } });

  await service.purge({ all: true });
  assert.deepEqual(captured, {});

  const before = Date.now() - 30 * 24 * 60 * 60 * 1000;
  await service.purge({ olderThanDays: 30 });
  const cutoff = captured.createdAt.$lt.getTime();
  assert.ok(cutoff >= before - 1000 && cutoff <= Date.now() - 30 * 24 * 60 * 60 * 1000 + 1000);

  await assert.rejects(() => service.purge({}), /ids, all or olderThanDays is required/);
  await assert.rejects(
    () => service.purge({ all: true, olderThanDays: 30 }),
    /Choose only one purge mode/,
  );
  await assert.rejects(
    () => service.purge({ olderThanDays: 0 }),
    /olderThanDays must be an integer between 1 and 3650/,
  );
});
