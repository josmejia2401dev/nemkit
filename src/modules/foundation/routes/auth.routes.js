'use strict';

const { express } = require('../internal');
const authUsersRoutes = require('../auth-users/auth-users.route');
const authEmployeesRoutes = require('../auth-employees/auth-employees.route');

const router = express.Router();

router.use('/users', authUsersRoutes);
router.use('/employees', authEmployeesRoutes);

module.exports = router;
