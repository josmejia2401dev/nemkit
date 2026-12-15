'use strict';

const { express } = require('../internal');
const { requireRole } = require('../middlewares/authorize.middleware');
const { paymentsController: c } = require('./payments.controller');

const tenantRouter = express.Router();
tenantRouter.get('/instructions', requireRole('ADMIN'), c.instructions.bind(c));
tenantRouter.get('/', requireRole('ADMIN'), c.listMine.bind(c));
tenantRouter.get('/:id', requireRole('ADMIN'), c.getMine.bind(c));

const sysRouter = express.Router();
sysRouter.get('/', c.listAll.bind(c));
sysRouter.get('/:id', c.getAny.bind(c));

module.exports = { tenantRouter, sysRouter };
