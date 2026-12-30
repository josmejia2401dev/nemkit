'use strict';

const { express } = require('../../internal');
const { geoObservationController: c } = require('./geo-observation.controller');

const router = express.Router();

router.get('/observations', c.listObservations.bind(c));
router.get('/stats', c.geoStats.bind(c));

module.exports = router;
