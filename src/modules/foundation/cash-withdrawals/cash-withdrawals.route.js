'use strict';

const { express } = require('../internal');
const { requireRole } = require('../middlewares/authorize.middleware');
const { requireCompanyMember } = require('../middlewares/users.middleware');
const { cashWithdrawalsController: c } = require('./cash-withdrawals.controller');

const router = express.Router();

router.use(requireCompanyMember);

router.get('/', c.list.bind(c));
router.get('/summary', c.summary.bind(c));
router.post('/', requireRole('ADMIN'), c.create.bind(c));
router.get('/:id', c.get.bind(c));
router.put('/:id', requireRole('ADMIN'), c.update.bind(c));
router.delete('/:id', requireRole('ADMIN'), c.remove.bind(c));

module.exports = router;
