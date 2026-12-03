'use strict';

const { express } = require('../internal');
const { legalController: c } = require('./legal.controller');

/** Lectura pública de documentos legales, previa al registro. */
const publicRouter = express.Router();
publicRouter.get('/documents', c.listDocuments.bind(c));
publicRouter.get('/documents/:slug', c.getDocument.bind(c));

/** Consentimiento del usuario autenticado. */
const authenticatedRouter = express.Router();
authenticatedRouter.get('/consent', c.getConsent.bind(c));
authenticatedRouter.put('/consent', c.updateConsent.bind(c));

module.exports = { publicRouter, authenticatedRouter };
