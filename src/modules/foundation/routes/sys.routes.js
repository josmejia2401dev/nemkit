'use strict';

const { express } = require('../internal');
const { requireSuperAdmin } = require('../middlewares/sys.middleware');
const sysOverviewRoutes = require('../sys-overview/sys-overview.routes');
const sysUsersRoutes = require('../sys-users/sys-users.routes');
const sysCompaniesRoutes = require('../sys-companies/sys-companies.routes');
const sysEmployeesRoutes = require('../sys-employees/sys-employees.routes');
const securityRoutes = require('../security/security.routes');

const router = express.Router();

router.use(requireSuperAdmin);
router.use('/overview', sysOverviewRoutes);
router.use('/users', sysUsersRoutes);
router.use('/companies', sysCompaniesRoutes);
router.use('/employees', sysEmployeesRoutes);
router.use('/security', securityRoutes);

module.exports = router;
