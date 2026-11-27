'use strict';

const { express } = require('../internal');
const authUsersRoutes = require('../auth-users/auth-users.routes');
const authEmployeesRoutes = require('../auth-employees/auth-employees.routes');

const router = express.Router();

router.use('/users', authUsersRoutes);
router.use('/employees', authEmployeesRoutes);

module.exports = router;
