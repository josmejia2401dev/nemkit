'use strict';

const { express, RequestContext } = require('../internal');
const { getPushConfig } = require('../context');
const { authenticate } = require('../middlewares/auth.middleware');
const authRoutes = require('./auth.routes');
const legalRoute = require('../legal/legal.route');
const feedbackRoutes = require('../feedback/feedback.route');
const sysRoutes = require('./sys.routes');
const usersRoutes = require('./users.routes');
const employeesRoutes = require('./employees.routes');
const customersRoute = require('../customers/customers.route');
const suppliersRoute = require('../suppliers/suppliers.route');
const contactsRoute = require('../contacts/contacts.route');
const cashWithdrawalsRoute = require('../cash-withdrawals/cash-withdrawals.route');
const limitsRoutes = require('../limits/limits.route');
const paymentsRoute = require('../payments/payments.route');

const router = express.Router();

router.use('/auth', authRoutes);
// Documentos legales públicos: se leen antes de registrarse.
router.use('/legal', legalRoute.publicRouter);

router.use(authenticate);
router.use((req, _res, next) => {
  if (req.user?.id != null) RequestContext.setUserId(req.user.id);
  next();
});

router.use('/legal', legalRoute.authenticatedRouter);
router.use('/feedback', feedbackRoutes);
router.use('/sys', sysRoutes);
router.use('/limits', limitsRoutes);
router.use('/users', usersRoutes);
router.use('/employees', employeesRoutes);
router.use('/customers', customersRoute);
router.use('/suppliers', suppliersRoute);
router.use('/contacts', contactsRoute);
router.use('/cash-withdrawals', cashWithdrawalsRoute);
router.use('/payments', paymentsRoute.tenantRouter);
// En modo `external` el motor Web Push vive en otro servicio (Notify).
if (getPushConfig().mode === 'local') {
  router.use('/push', require('../push/push.routes').tenantRouter);
}

module.exports = router;
