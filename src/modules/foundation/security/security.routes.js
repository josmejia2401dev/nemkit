'use strict';

const { express } = require('../internal');
const { securityController: c } = require('./security.controller');

const router = express.Router();

router.get('/summary', c.summary.bind(c));

router.get('/registrations', c.listRegistrations.bind(c));
router.get('/registrations/:id', c.getRegistration.bind(c));

router.get('/blocked-emails', c.listBlockedEmails.bind(c));
router.post('/blocked-emails', c.createBlockedEmail.bind(c));
router.patch('/blocked-emails/:id', c.updateBlockedEmail.bind(c));
router.delete('/blocked-emails/:id', c.deleteBlockedEmail.bind(c));

router.get('/blocked-ips', c.listBlockedIps.bind(c));
router.post('/blocked-ips', c.createBlockedIp.bind(c));
router.patch('/blocked-ips/:id', c.updateBlockedIp.bind(c));
router.delete('/blocked-ips/:id', c.deleteBlockedIp.bind(c));

module.exports = router;
