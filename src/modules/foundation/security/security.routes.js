'use strict';

const { express } = require('../internal');

const router = express.Router();

router.use(require('./security-overview/security-overview.routes'));
router.use(require('./security-country/security-country.routes'));
router.use(require('./security-exceptions/security-exceptions.routes'));
router.use(require('./registration-audit/registration-audit.routes'));
router.use('/geo', require('./geo-ips/geo-ips.routes'));
router.use(require('./blocked-emails/blocked-emails.routes'));
router.use(require('./blocked-ips/blocked-ips.routes'));

module.exports = router;
