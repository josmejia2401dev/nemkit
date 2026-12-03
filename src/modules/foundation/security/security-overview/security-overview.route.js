const { express } = require('../../internal');
const { securityOverviewController: c } = require('./security-overview.controller');
const router = express.Router();
router.get('/summary', c.summary.bind(c));
module.exports = router;
