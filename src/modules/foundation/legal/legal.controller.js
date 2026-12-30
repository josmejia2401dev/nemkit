'use strict';

const { success } = require('../internal');
const { resolveClientIp } = require('../security/shared/request-context');
const { legalService } = require('./legal.service');
const { marketingConsentSchema } = require('./legal.validator');

class LegalController {
  /** GET /legal/documents — índice público de documentos vigentes. */
  listDocuments(_req, res, next) {
    try {
      return success(res, {
        documents: legalService.listDocuments(),
        current: legalService.currentVersions(),
      });
    } catch (error) {
      next(error);
    }
  }

  /** GET /legal/documents/:slug — documento completo. */
  getDocument(req, res, next) {
    try {
      return success(res, legalService.getDocument(req.params.slug));
    } catch (error) {
      next(error);
    }
  }

  /** GET /legal/consent — consentimiento del usuario autenticado. */
  async getConsent(req, res, next) {
    try {
      return success(res, await legalService.getConsent(req.user.id));
    } catch (error) {
      next(error);
    }
  }

  /** PUT /legal/consent — autorización opcional de marketing. */
  async updateConsent(req, res, next) {
    try {
      const { errorResponse, sanitized } = marketingConsentSchema.check(req.body ?? {}, req);
      if (errorResponse) return res.status(400).json(errorResponse);
      const consent = await legalService.setMarketingConsent(req.user.id, sanitized.marketingConsent, {
        ip: resolveClientIp(req),
        userAgent: typeof req.headers['user-agent'] === 'string'
          ? req.headers['user-agent'].slice(0, 512)
          : null,
      });
      return success(res, consent, 'Autorización de comunicaciones actualizada');
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { LegalController, legalController: new LegalController() };
