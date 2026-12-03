const { express } = require('../../internal');
const { securitySettingsController: c } = require('./security-settings.controller');
const router = express.Router();
router.get('/settings', c.getSettings.bind(c));
router.put('/settings', c.updateSettings.bind(c));
router.post('/settings/reset', c.resetSettings.bind(c));
module.exports = router;
