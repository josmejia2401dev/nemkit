'use strict';

const { express } = require('../internal');
const {
  requireCompanyAdmin,
  requireCompanyOrSuperAdmin,
} = require('../middlewares/users.middleware');
const usersProfileRoutes = require('../users-profile/users-profile.routes');
const employeesRoutes = require('../employees/employees.routes');

const router = express.Router();

router.use('/profile', requireCompanyOrSuperAdmin, usersProfileRoutes);
router.use('/employees', requireCompanyAdmin, employeesRoutes);

module.exports = router;
