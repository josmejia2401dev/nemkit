'use strict';

const { BaseService, HttpError } = require('../internal');
const { LegalRepository } = require('./legal.repository');
const { LEGAL_DOCUMENTS } = require('./legal.content');
const {
  LEGAL_DOCUMENT_TYPE,
  LEGAL_SLUG,
  LEGAL_ACCEPTANCE_REQUIRED_MESSAGE,
} = require('./legal.constants');
const { usersService } = require('../users/users.service');

const DOCUMENTS_BY_SLUG = new Map(LEGAL_DOCUMENTS.map((doc) => [doc.slug, doc]));
const DOCUMENTS_BY_TYPE = new Map(LEGAL_DOCUMENTS.map((doc) => [doc.type, doc]));

function summaryOf(doc) {
  return {
    slug: doc.slug,
    type: doc.type,
    title: doc.title,
    version: doc.version,
    updatedAt: doc.updatedAt,
    summary: doc.summary,
  };
}

class LegalService extends BaseService {
  constructor() {
    super(new LegalRepository());
    this.notFoundMessage = 'Documento legal no encontrado';
  }

  /** Índice de documentos vigentes (sin el cuerpo completo). */
  listDocuments() {
    return LEGAL_DOCUMENTS.map(summaryOf);
  }

  /** Documento completo por slug (`terminos`, `privacidad`). */
  getDocument(slug) {
    const key = String(slug ?? '').trim().toLowerCase();
    const doc = DOCUMENTS_BY_SLUG.get(key);
    if (!doc) throw HttpError.notFound(`Documento legal '${key}' no encontrado`);
    return doc;
  }

  /** Versiones vigentes: es lo que el registro exige aceptar. */
  currentVersions() {
    const terms = DOCUMENTS_BY_TYPE.get(LEGAL_DOCUMENT_TYPE.TERMS);
    const privacy = DOCUMENTS_BY_TYPE.get(LEGAL_DOCUMENT_TYPE.PRIVACY);
    return {
      termsVersion: terms.version,
      privacyVersion: privacy.version,
      termsSlug: LEGAL_SLUG.TERMS,
      privacySlug: LEGAL_SLUG.PRIVACY,
      updatedAt: terms.updatedAt,
    };
  }

  /**
   * Valida la aceptación del registro y devuelve el snapshot que se persiste en
   * el usuario y en el histórico de aceptaciones.
   *
   * `termsVersion` y `privacyVersion` son opcionales: si el cliente los envía y
   * ya no coinciden con la versión publicada, se rechaza el registro para que el
   * usuario vuelva a leer el documento vigente.
   *
   * @param {{acceptedTerms?: boolean, termsVersion?: string, privacyVersion?: string, marketingConsent?: boolean}} payload
   */
  assertRegistrationConsent(payload = {}) {
    if (payload.acceptedTerms !== true) {
      throw HttpError.badRequest(LEGAL_ACCEPTANCE_REQUIRED_MESSAGE);
    }

    const { termsVersion, privacyVersion } = this.currentVersions();

    if (payload.termsVersion && payload.termsVersion !== termsVersion) {
      throw new HttpError(409, 'Los Términos y Condiciones fueron actualizados. Vuelve a leerlos y acéptalos para continuar.', {
        code: 'LEGAL_TERMS_OUTDATED',
        currentVersion: termsVersion,
      });
    }

    if (payload.privacyVersion && payload.privacyVersion !== privacyVersion) {
      throw new HttpError(409, 'La Política de Tratamiento de Datos fue actualizada. Vuelve a leerla y acéptala para continuar.', {
        code: 'LEGAL_PRIVACY_OUTDATED',
        currentVersion: privacyVersion,
      });
    }

    const acceptedAt = new Date();
    return {
      consents: {
        termsAndConditions: { accepted: true, acceptedAt },
        personalDataProcessing: { accepted: true, acceptedAt },
      },
      termsVersion,
      privacyVersion,
      marketingConsent: payload.marketingConsent === true,
      marketingConsentUpdatedAt: payload.marketingConsent === true ? acceptedAt : null,
      source: 'register',
    };
  }

  /**
   * Guarda una fila inmutable de auditoría con la versión aceptada y el contexto
   * técnico. La copia resumida vive en `foundation_users.consents`.
   */
  recordAcceptance({
    userId,
    termsVersion,
    privacyVersion,
    acceptedAt,
    marketingConsent = false,
    ip = null,
    userAgent = null,
    source = 'register',
  }) {
    const at = acceptedAt ?? new Date();
    return this.create({
      userId,
      termsVersion,
      privacyVersion,
      acceptedAt: at,
      documentTypes: source === 'register'
        ? [LEGAL_DOCUMENT_TYPE.TERMS, LEGAL_DOCUMENT_TYPE.PRIVACY]
        : [],
      marketingConsent: marketingConsent === true,
      marketingConsentAt: marketingConsent === true ? at : null,
      ip,
      userAgent,
      source,
    });
  }

  /** Último estado de consentimiento del usuario, contrastado con la versión vigente. */
  async getConsent(userId) {
    const latest = await this.repository.findLatestByUser(userId);
    const current = this.currentVersions();
    const acceptedAt = latest?.acceptedAt ?? null;
    return {
      userId,
      consents: {
        termsAndConditions: {
          accepted: Boolean(latest),
          acceptedAt,
        },
        personalDataProcessing: {
          accepted: Boolean(latest),
          acceptedAt,
        },
      },
      termsVersion: latest?.termsVersion ?? null,
      privacyVersion: latest?.privacyVersion ?? null,
      marketingConsent: latest?.marketingConsent === true,
      marketingConsentUpdatedAt: latest?.marketingConsentUpdatedAt ?? null,
      current,
      needsAcceptance: !latest
        || latest.termsVersion !== current.termsVersion
        || latest.privacyVersion !== current.privacyVersion,
    };
  }

  /**
   * Actualiza únicamente la autorización opcional de marketing. No toca la
   * aceptación de los términos: son consentimientos independientes.
   */
  async setMarketingConsent(userId, enabled, meta = {}) {
    const latest = await this.repository.findLatestByUser(userId);
    if (!latest) {
      throw new HttpError(409, 'No hay una aceptación de términos registrada para este usuario.', {
        code: 'LEGAL_ACCEPTANCE_MISSING',
      });
    }

    const now = new Date();
    await usersService.updateById(userId, {
      marketingConsent: enabled === true,
      marketingConsentUpdatedAt: now,
    }, userId);

    await this.recordAcceptance({
      userId,
      termsVersion: latest.termsVersion,
      privacyVersion: latest.privacyVersion,
      acceptedAt: latest.acceptedAt,
      marketingConsent: enabled === true,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
      source: 'consent-update',
    });

    return this.getConsent(userId);
  }
}

module.exports = { LegalService, legalService: new LegalService() };
