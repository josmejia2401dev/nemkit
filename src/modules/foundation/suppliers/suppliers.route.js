'use strict';

const { express } = require('../internal');
const { requireRole } = require('../middlewares/authorize.middleware');
const { suppliersController: c } = require('./suppliers.controller');

const router = express.Router();

router.get('/', c.list.bind(c));
router.get('/options', c.options.bind(c));
router.post('/', requireRole('ADMIN'), c.create.bind(c));
router.get('/:id', c.get.bind(c));
router.put('/:id', requireRole('ADMIN'), c.update.bind(c));
router.patch('/:id/status', requireRole('ADMIN'), c.setStatus.bind(c));

module.exports = router;
