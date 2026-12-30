'use strict';

const { express } = require('../../internal');
const { geoIpController: c } = require('./geo-ips.controller');

const router = express.Router();

router.get('/ips', c.listIps.bind(c));
router.get('/ips/stats', c.geoStats.bind(c));

module.exports = router;
