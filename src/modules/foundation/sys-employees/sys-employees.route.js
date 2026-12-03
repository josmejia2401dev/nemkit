'use strict';

const { express } = require('../internal');
const { platformEmployeesController: controller } = require('./sys-employees.controller');

const router = express.Router();

router.get('/', controller.list.bind(controller));

module.exports = router;
