'use strict';

const { express } = require('../internal');
const { platformOverviewController: c } = require('./sys-overview.controller');

const router = express.Router();

router.get('/', c.get.bind(c));

module.exports = router;
