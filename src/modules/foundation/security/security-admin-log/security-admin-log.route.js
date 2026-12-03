const { express } = require('../../internal');
const { securityAdminLogController: c } = require('./security-admin-log.controller');
const router = express.Router();
router.get('/admin-log', c.listAdminLog.bind(c));
module.exports = router;
