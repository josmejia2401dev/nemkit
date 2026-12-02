'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { configureFoundation } = require('../src/modules/foundation/context');

configureFoundation({
  env: {},
  logger: { info() {}, warn() {}, error() {}, debug() {} },
});

const { LEGAL_DOCUMENTS } = require('../src/modules/foundation/legal/legal.content');
const { legalService } = require('../src/modules/foundation/legal/legal.service');
const { LEGAL_SLUG, LEGAL_VERSION } = require('../src/modules/foundation/legal/legal.constants');

test('los documentos legales tienen estructura renderizable y slugs únicos', () => {
  const slugs = LEGAL_DOCUMENTS.map((doc) => doc.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  assert.deepEqual(slugs.sort(), [LEGAL_SLUG.PRIVACY, LEGAL_SLUG.TERMS].sort());

  for (const doc of LEGAL_DOCUMENTS) {
    assert.ok(doc.title.length > 10, `${doc.slug}: título`);
    assert.equal(doc.version, LEGAL_VERSION, `${doc.slug}: versión`);
    assert.ok(doc.notice.includes('cualquier momento'), `${doc.slug}: aviso de cambios`);
    assert.ok(doc.sections.length >= 10, `${doc.slug}: secciones`);

    const ids = doc.sections.map((section) => section.id);
    assert.equal(new Set(ids).size, ids.length, `${doc.slug}: ids de sección únicos`);
    for (const section of doc.sections) {
      assert.ok(section.title.length > 3, `${doc.slug}/${section.id}: título`);
      const content = (section.paragraphs?.length ?? 0)
        + (section.bullets?.length ?? 0)
        + (section.paragraphsAfter?.length ?? 0);
      assert.ok(content > 0, `${doc.slug}/${section.id}: contenido`);
    }
  }
});

test('getDocument resuelve por slug y falla con 404 si no existe', () => {
  assert.equal(legalService.getDocument('terminos').slug, LEGAL_SLUG.TERMS);
  assert.equal(legalService.getDocument('PRIVACIDAD').slug, LEGAL_SLUG.PRIVACY);
  assert.throws(() => legalService.getDocument('otro'), (error) => error.statusCode === 404);
});

test('currentVersions devuelve las versiones publicadas', () => {
  const versions = legalService.currentVersions();
  assert.equal(versions.termsVersion, LEGAL_VERSION);
  assert.equal(versions.privacyVersion, LEGAL_VERSION);
  assert.equal(versions.termsSlug, LEGAL_SLUG.TERMS);
  assert.equal(versions.privacySlug, LEGAL_SLUG.PRIVACY);
});

test('el registro exige aceptar los términos', () => {
  assert.throws(
    () => legalService.assertRegistrationConsent({}),
    (error) => error.statusCode === 400 && /Debes aceptar/.test(error.message),
  );
  assert.throws(
    () => legalService.assertRegistrationConsent({ acceptedTerms: false }),
    (error) => error.statusCode === 400,
  );
});

test('rechaza aceptaciones de versiones anteriores', () => {
  assert.throws(
    () => legalService.assertRegistrationConsent({ acceptedTerms: true, termsVersion: '2020-01-01' }),
    (error) => error.statusCode === 409 && error.code === 'LEGAL_TERMS_OUTDATED',
  );
  assert.throws(
    () => legalService.assertRegistrationConsent({ acceptedTerms: true, privacyVersion: '2020-01-01' }),
    (error) => error.statusCode === 409 && error.code === 'LEGAL_PRIVACY_OUTDATED',
  );
});

test('construye el snapshot de aceptación con marketing independiente', () => {
  const withoutMarketing = legalService.assertRegistrationConsent({ acceptedTerms: true });
  assert.equal(withoutMarketing.consents.termsAndConditions.accepted, true);
  assert.equal(withoutMarketing.consents.personalDataProcessing.accepted, true);
  assert.equal(withoutMarketing.marketingConsent, false);
  assert.equal(withoutMarketing.termsVersion, LEGAL_VERSION);
  assert.equal(withoutMarketing.privacyVersion, LEGAL_VERSION);
  assert.ok(withoutMarketing.consents.termsAndConditions.acceptedAt instanceof Date);
  assert.equal(
    withoutMarketing.consents.termsAndConditions.acceptedAt,
    withoutMarketing.consents.personalDataProcessing.acceptedAt,
  );

  const withMarketing = legalService.assertRegistrationConsent({
    acceptedTerms: true,
    marketingConsent: true,
  });
  assert.equal(withMarketing.marketingConsent, true);
});
