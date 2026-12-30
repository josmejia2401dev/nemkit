'use strict';

const { express } = require('../internal');

const router = express.Router();

router.use(require('./security-overview/security-overview.route'));
router.use(require('./security-country/security-country.route'));
router.use(require('./security-exceptions/security-exceptions.route'));
router.use(require('./registration-audit/registration-audit.route'));
router.use('/geo', require('./geo-observations/geo-observations.routes'));
router.use(require('./blocked-emails/blocked-emails.route'));
router.use(require('./blocked-ips/blocked-ips.route'));

module.exports = router;
