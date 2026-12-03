'use strict';

const { express } = require('../internal');

const router = express.Router();

router.use(require('./security-overview/security-overview.route'));
router.use(require('./security-settings/security-settings.route'));
router.use(require('./security-country/security-country.route'));
router.use(require('./security-exceptions/security-exceptions.route'));
router.use(require('./registration-audit/registration-audit.route'));
router.use(require('./blocked-emails/blocked-emails.route'));
router.use(require('./blocked-ips/blocked-ips.route'));
router.use(require('./security-admin-log/security-admin-log.route'));

module.exports = router;
