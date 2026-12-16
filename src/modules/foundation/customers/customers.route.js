'use strict';

const { express } = require('../internal');
const { requireRole } = require('../middlewares/authorize.middleware');
const { requireCompanyMember } = require('../middlewares/users.middleware');
const { customersController: c } = require('./customers.controller');

const router = express.Router();
const WRITERS = ['ADMIN', 'CASHIER', 'SELLER', 'WAITER'];

// Los contactos operativos se consultan en el ámbito de la empresa, también
// cuando la sesión es de un empleado (el empleado hereda el userId del dueño).
router.use(requireCompanyMember);
router.get('/', c.list.bind(c));
router.get('/options', c.options.bind(c));
router.post('/', requireRole(...WRITERS), c.create.bind(c));
router.get('/:id', c.get.bind(c));
router.put('/:id', requireRole(...WRITERS), c.update.bind(c));
router.patch('/:id/status', requireRole(...WRITERS), c.setStatus.bind(c));

module.exports = router;
