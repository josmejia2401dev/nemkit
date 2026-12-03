'use strict';

/**
 * Constantes compartidas por los módulos transversales de foundation.
 * Viven fuera de los micro módulos para que cada uno conserve sus seis
 * archivos estándar y evitar duplicación de enums.
 */

const CUSTOMER_STATUS = Object.freeze({
  ACTIVE: 'active',
  INACTIVE: 'inactive',
});
const CUSTOMER_STATUSES = Object.freeze(Object.values(CUSTOMER_STATUS));

const CUSTOMER_GENDERS = Object.freeze([
  'male',
  'female',
  'other',
  'prefer_not_say',
]);

const CONTACT_KIND = Object.freeze({
  CUSTOMER: 'customer',
  SUPPLIER: 'supplier',
});

const CASH_WITHDRAWAL_REASON = Object.freeze({
  OPERATING_EXPENSE: 'operating_expense',
  SUPPLIER_PAYMENT: 'supplier_payment',
  SALARY_ADVANCE: 'salary_advance',
  OWNER_WITHDRAWAL: 'owner_withdrawal',
  PETTY_CASH: 'petty_cash',
  OTHER: 'other',
});
const CASH_WITHDRAWAL_REASONS = Object.freeze(Object.values(CASH_WITHDRAWAL_REASON));
const CASH_WITHDRAWAL_REASON_LABELS = Object.freeze({
  operating_expense: 'Gasto operativo',
  supplier_payment: 'Pago a proveedor',
  salary_advance: 'Adelanto de nómina',
  owner_withdrawal: 'Retiro del propietario',
  petty_cash: 'Caja menor',
  other: 'Otro',
});

const CASH_WITHDRAWAL_METHOD = Object.freeze({
  CASH: 'cash',
  TRANSFER: 'transfer',
  NEQUI: 'nequi',
  DAVIPLATA: 'daviplata',
  CARD: 'card',
});
const CASH_WITHDRAWAL_METHODS = Object.freeze(Object.values(CASH_WITHDRAWAL_METHOD));
const CASH_WITHDRAWAL_METHOD_LABELS = Object.freeze({
  cash: 'Efectivo',
  transfer: 'Transferencia',
  nequi: 'Nequi',
  daviplata: 'Daviplata',
  card: 'Tarjeta',
});



/** Tipos de cuenta de foundation. */
const ACCOUNT_TYPE = Object.freeze({
  COMPANY_OWNER: 'company_owner',
  EMPLOYEE: 'employee',
  UNASSIGNED_EMPLOYEE: 'unassigned_employee',
  SUPERADMIN: 'super_admin',
});
const ACCOUNT_TYPES = Object.freeze(Object.values(ACCOUNT_TYPE));

/** Cargos operativos de un empleado y su mapeo a roles JWT. */
const EMPLOYEE_ROLE = Object.freeze({
  ADMIN: 'admin',
  CASHIER: 'cashier',
  SELLER: 'seller',
  COURIER: 'courier',
  WAREHOUSE: 'warehouse',
  WAITER: 'waiter',
  COOK: 'cook',
});
const EMPLOYEE_STATUS = Object.freeze({ ACTIVE: 'active', INACTIVE: 'inactive' });
const DOCUMENT_TYPE = Object.freeze({ CC: 'CC', CE: 'CE', NIT: 'NIT', PAS: 'PAS', TI: 'TI' });
const EMPLOYEE_ROLE_TO_USER_ROLES = Object.freeze({
  [EMPLOYEE_ROLE.ADMIN]: ['ADMIN'],
  [EMPLOYEE_ROLE.CASHIER]: ['CASHIER'],
  [EMPLOYEE_ROLE.SELLER]: ['SELLER'],
  [EMPLOYEE_ROLE.COURIER]: ['COURIER'],
  [EMPLOYEE_ROLE.WAREHOUSE]: ['WAREHOUSE'],
  [EMPLOYEE_ROLE.WAITER]: ['WAITER'],
  [EMPLOYEE_ROLE.COOK]: ['COOK'],
});
const EMPLOYEE_ROLES = Object.freeze(Object.values(EMPLOYEE_ROLE));
const EMPLOYEE_STATUSES = Object.freeze(Object.values(EMPLOYEE_STATUS));
const DOCUMENT_TYPES = Object.freeze(Object.values(DOCUMENT_TYPE));

/** Límites y planes de foundation. */
const LIMIT_PERIOD = Object.freeze({ TOTAL: 'total', MONTH: 'month' });
const BUSINESS_TIMEZONE = 'America/Bogota';
const PLANS = Object.freeze({
  free: Object.freeze({
    code: 'free',
    name: 'Gratuito',
    price: 0,
    currency: 'COP',
    limits: Object.freeze({}),
    caps: Object.freeze({}),
  }),
});
const DEFAULT_PLAN = 'free';
const LIMIT_LABELS = Object.freeze({});


module.exports = {
  CUSTOMER_STATUS,
  CUSTOMER_STATUSES,
  CUSTOMER_GENDERS,
  CONTACT_KIND,
  CASH_WITHDRAWAL_REASON,
  CASH_WITHDRAWAL_REASONS,
  CASH_WITHDRAWAL_REASON_LABELS,
  CASH_WITHDRAWAL_METHOD,
  CASH_WITHDRAWAL_METHODS,
  CASH_WITHDRAWAL_METHOD_LABELS,
  ACCOUNT_TYPE,
  ACCOUNT_TYPES,
  EMPLOYEE_ROLE,
  EMPLOYEE_ROLES,
  EMPLOYEE_STATUS,
  EMPLOYEE_STATUSES,
  DOCUMENT_TYPE,
  DOCUMENT_TYPES,
  EMPLOYEE_ROLE_TO_USER_ROLES,
  LIMIT_PERIOD,
  BUSINESS_TIMEZONE,
  PLANS,
  DEFAULT_PLAN,
  LIMIT_LABELS,
};
