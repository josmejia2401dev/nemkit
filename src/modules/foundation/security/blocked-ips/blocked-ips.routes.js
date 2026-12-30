const { express } = require('../../internal');
const { blockedIpsController: c } = require('./blocked-ips.controller');
const router = express.Router();
router.get('/blocked-ips', c.listBlockedIps.bind(c));
router.post('/blocked-ips', c.createBlockedIp.bind(c));
router.patch('/blocked-ips/:id', c.updateBlockedIp.bind(c));
router.delete('/blocked-ips/:id', c.deleteBlockedIp.bind(c));
module.exports = router;
