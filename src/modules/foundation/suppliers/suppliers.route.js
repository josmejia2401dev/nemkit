'use strict';

const { express } = require('../internal');
const { requireRole } = require('../middlewares/authorize.middleware');
const { requireCompanyMember } = require('../middlewares/users.middleware');
const { suppliersController: c } = require('./suppliers.controller');

const router = express.Router();
const WRITERS = ['ADMIN', 'WAREHOUSE'];

// Proveedores de la empresa: lectura y escritura acotadas al dueño, con
// escritura para administración y bodega.
router.use(requireCompanyMember);
router.get('/', c.list.bind(c));
router.get('/options', c.options.bind(c));
router.post('/', requireRole(...WRITERS), c.create.bind(c));
router.get('/:id', c.get.bind(c));
router.put('/:id', requireRole(...WRITERS), c.update.bind(c));
router.patch('/:id/status', requireRole(...WRITERS), c.setStatus.bind(c));

module.exports = router;
