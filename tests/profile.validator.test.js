'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { profileSchema } = require('../src/modules/foundation/users-profile/users-profile.validator');

test('el perfil exige nombre de negocio de al menos 2 caracteres', () => {
  const short = profileSchema.validate({ companyName: ' A ' });
  assert.equal(short.valid, false);
  assert.ok(short.errors.some((error) => error.field === 'companyName' && /at least 2 characters/.test(error.message)));

  const valid = profileSchema.validate({ companyName: '  Mi Negocio  ' });
  assert.equal(valid.valid, true);
  assert.equal(valid.sanitized.companyName, 'Mi Negocio');
});

test('el perfil valida formato y existencia real de fechas fiscales', () => {
  for (const field of ['invoiceResolutionDate', 'invoiceResolutionValidFrom', 'invoiceResolutionValidUntil']) {
    const badFormat = profileSchema.validate({ [field]: '15/01/2026' });
    assert.equal(badFormat.valid, false, field);
    assert.ok(
      badFormat.errors.some((error) => error.field === field && /YYYY-MM-DD/.test(error.message)),
      `${field} formato`,
    );

    const badCalendar = profileSchema.validate({ [field]: '2026-02-30' });
    assert.equal(badCalendar.valid, false, field);
    assert.ok(
      badCalendar.errors.some((error) => error.field === field && /valid calendar date/.test(error.message)),
      `${field} calendario`,
    );

    const tooLong = profileSchema.validate({ [field]: '2026-01-15T00:00:00Z' });
    assert.equal(tooLong.valid, false, field);
    assert.ok(tooLong.errors.some((error) => error.field === field), `${field} longitud`);

    const valid = profileSchema.validate({ [field]: '2026-01-15' });
    assert.equal(valid.valid, true, field);
    assert.equal(valid.sanitized[field], '2026-01-15');
  }
  const empty = profileSchema.validate({ invoiceResolutionDate: '' });
  assert.equal(empty.valid, true);
});
