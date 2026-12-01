'use strict';

const { express } = require('../internal');
const { legalController: c } = require('./legal.controller');

/** Consentimiento del usuario autenticado (consulta y actualización). */
const router = express.Router();

router.get('/consent', c.getConsent.bind(c));
router.put('/consent', c.updateConsent.bind(c));

module.exports = router;
