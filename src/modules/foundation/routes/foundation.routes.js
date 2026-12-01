'use strict';

const { express, RequestContext } = require('../internal');
const { authenticate } = require('../middlewares/auth.middleware');
const authRoutes = require('./auth.routes');
const legalRoutes = require('../legal/legal.routes');
const legalConsentRoutes = require('../legal/legal-consent.routes');
const feedbackRoutes = require('../feedback/feedback.routes');
const sysRoutes = require('./sys.routes');
const usersRoutes = require('./users.routes');
const employeesRoutes = require('./employees.routes');
const limitsRoutes = require('../limits/limits.routes');

const router = express.Router();

router.use('/auth', authRoutes);
// Documentos legales públicos: se leen antes de registrarse.
router.use('/legal', legalRoutes);

router.use(authenticate);
router.use((req, _res, next) => {
  if (req.user?.id != null) RequestContext.setUserId(req.user.id);
  next();
});

router.use('/legal', legalConsentRoutes);
router.use('/feedback', feedbackRoutes);
router.use('/sys', sysRoutes);
router.use('/limits', limitsRoutes);
router.use('/users', usersRoutes);
router.use('/employees', employeesRoutes);

module.exports = router;
