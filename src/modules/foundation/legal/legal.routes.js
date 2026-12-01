'use strict';

const { express } = require('../internal');
const { legalController: c } = require('./legal.controller');

/**
 * Documentos legales públicos: no requieren sesión para poder leerlos antes de
 * registrarse. Las rutas de consentimiento viven en `legal-consent.routes.js`
 * porque sí exigen autenticación.
 */
const router = express.Router();

router.get('/documents', c.listDocuments.bind(c));
router.get('/documents/:slug', c.getDocument.bind(c));

module.exports = router;
