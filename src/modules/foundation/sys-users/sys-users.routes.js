'use strict';

const { express } = require('../internal');
const { platformUsersController: c } = require('./sys-users.controller');

const router = express.Router();

router.get('/', c.list.bind(c));
router.get('/:id', c.get.bind(c));

module.exports = router;
