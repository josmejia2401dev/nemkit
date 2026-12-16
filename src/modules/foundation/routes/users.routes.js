'use strict';

const { express } = require('../internal');
const {
  requireCompanyMember,
  requireCompanyAdmin,
  requireCompanyOrSuperAdmin,
} = require('../middlewares/users.middleware');
const { requireRole } = require('../middlewares/authorize.middleware');
const usersProfileRoutes = require('../users-profile/users-profile.route');
const employeesRoutes = require('../employees/employees.route');
const { employeesController } = require('../employees/employees.controller');

const router = express.Router();

// Selector operativo (ventas, domicilios y movimientos): dueño o empleado
// activo, nunca gestión de empleados (listar/crear/editar/clave siguen solo
// para ADMIN).
router.get(
  '/employees/options',
  requireCompanyMember,
  requireRole('ADMIN', 'CASHIER', 'SELLER', 'WAITER', 'WAREHOUSE'),
  employeesController.options.bind(employeesController),
);
router.use('/profile', requireCompanyOrSuperAdmin, usersProfileRoutes);
router.use('/employees', requireCompanyAdmin, employeesRoutes);

module.exports = router;
