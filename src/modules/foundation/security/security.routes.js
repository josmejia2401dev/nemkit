'use strict';

const { express } = require('../internal');
const { securityController: c } = require('./security.controller');

const router = express.Router();

router.get('/summary', c.summary.bind(c));

// ── Configuración del motor ──────────────────────────────
router.get('/settings', c.getSettings.bind(c));
router.put('/settings', c.updateSettings.bind(c));
router.post('/settings/reset', c.resetSettings.bind(c));

// ── Países ───────────────────────────────────────────────
router.get('/countries/catalog', c.countryCatalog.bind(c));
router.get('/countries', c.listCountries.bind(c));
router.post('/countries', c.createCountry.bind(c));
router.post('/countries/bulk', c.bulkCountries.bind(c));
router.patch('/countries/:id', c.updateCountry.bind(c));
router.delete('/countries/:id', c.deleteCountry.bind(c));

// ── Excepciones (allowlist de soporte) ───────────────────
router.get('/exceptions', c.listExceptions.bind(c));
router.post('/exceptions', c.createException.bind(c));
router.patch('/exceptions/:id', c.updateException.bind(c));
router.delete('/exceptions/:id', c.deleteException.bind(c));

// ── Intentos de registro ─────────────────────────────────
router.get('/registrations/export', c.exportRegistrations.bind(c));
router.get('/registrations/stats', c.registrationStats.bind(c));
router.post('/registrations/bulk-block', c.bulkBlockRegistrations.bind(c));
router.post('/registrations/purge', c.purgeRegistrations.bind(c));
router.post('/registrations/:id/block', c.blockRegistration.bind(c));
router.post('/registrations/:id/unblock', c.unblockRegistration.bind(c));
router.get('/registrations', c.listRegistrations.bind(c));
router.get('/registrations/:id', c.getRegistration.bind(c));
router.patch('/registrations/:id', c.reviewRegistration.bind(c));

// ── Correos y dominios ───────────────────────────────────
router.get('/blocked-emails', c.listBlockedEmails.bind(c));
router.post('/blocked-emails', c.createBlockedEmail.bind(c));
router.patch('/blocked-emails/:id', c.updateBlockedEmail.bind(c));
router.delete('/blocked-emails/:id', c.deleteBlockedEmail.bind(c));

// ── IPs y rangos ─────────────────────────────────────────
router.get('/blocked-ips', c.listBlockedIps.bind(c));
router.post('/blocked-ips', c.createBlockedIp.bind(c));
router.patch('/blocked-ips/:id', c.updateBlockedIp.bind(c));
router.delete('/blocked-ips/:id', c.deleteBlockedIp.bind(c));

// ── Bitácora ─────────────────────────────────────────────
router.get('/admin-log', c.listAdminLog.bind(c));

module.exports = router;
