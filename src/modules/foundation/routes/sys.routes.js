'use strict';

const { express } = require('../internal');
const { requireSuperAdmin } = require('../middlewares/sys.middleware');
const sysOverviewRoutes = require('../sys-overview/sys-overview.route');
const sysUsersRoutes = require('../sys-users/sys-users.route');
const sysCompaniesRoutes = require('../sys-companies/sys-companies.route');
const sysEmployeesRoutes = require('../sys-employees/sys-employees.route');
const securityRoutes = require('../security/security.route');
const paymentsRoute = require('../payments/payments.route');
const pushRoutes = require('../push/push.routes');

const router = express.Router();

router.use(requireSuperAdmin);
router.use('/overview', sysOverviewRoutes);
router.use('/users', sysUsersRoutes);
router.use('/companies', sysCompaniesRoutes);
router.use('/employees', sysEmployeesRoutes);
router.use('/security', securityRoutes);
router.use('/payments', paymentsRoute.sysRouter);
router.use('/push', pushRoutes.sysRouter);

module.exports = router;
