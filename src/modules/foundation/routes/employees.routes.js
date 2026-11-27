'use strict';

const { express } = require('../internal');
const { requireEmployee } = require('../middlewares/employees.middleware');
const employeesProfileRoutes = require('../employees-profile/employees-profile.routes');

const router = express.Router();

router.use(requireEmployee);
router.use('/profile', employeesProfileRoutes);

module.exports = router;
