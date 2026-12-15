'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { configureFoundation } = require('../src/modules/foundation/context');

const PLANS = {
  free: {
    code: 'free', name: 'Gratuito', price: 0, currency: 'COP',
    description: 'Plan gratuito',
    limits: { products: { max: 50, period: 'total' } },
    caps: {},
    features: { productPhotos: 1 },
  },
  basic: {
    code: 'basic', name: 'Básico', price: 3500, currency: 'COP', available: false,
    limits: { products: { max: 100, period: 'total' } },
    caps: { batch: 10 },
    features: { productPhotos: 2 },
  },
};

configureFoundation({
  env: { PAYMENT_NEQUI_PHONE: '300 123 4567' },
  logger: { info() {}, warn() {}, error() {}, debug() {} },
  plans: PLANS,
  counters: { products: async () => 0 },
});

const User = require('../src/modules/foundation/users/users.model');
const { LimitsService, planCatalog } = require('../src/modules/foundation/limits/limits.service');
const { PaymentsService } = require('../src/modules/foundation/payments/payments.service');
const {
  normalizePlanCatalog,
  validateLimitKey,
  validateLimitAmount,
} = require('../src/modules/foundation/limits/limits.validator');
const { paymentCreateSchema } = require('../src/modules/foundation/payments/payments.validator');

test('el catálogo se valida, normaliza y cachea por objeto inyectado', () => {
  const first = planCatalog();
  const second = planCatalog();
  assert.strictEqual(first, second);
  assert.equal(first.free.available, true);
  assert.equal(first.basic.available, false);
  assert.equal(first.basic.price, 3500);
  assert.ok(Object.isFrozen(first));
  assert.ok(Object.isFrozen(first.free.limits));
  const service = new LimitsService();
  const plans = service.getPlans();
  assert.equal(plans.length, 2);
  plans[0].limits.products.max = 999;
  assert.equal(service.getPlans()[0].limits.products.max, 50);
});

test('el validador de catálogo rechaza planes inválidos y claves peligrosas', () => {
  assert.throws(() => normalizePlanCatalog(null), /Invalid plan catalog/);
  assert.throws(() => normalizePlanCatalog({}), /at least one plan/);
  assert.throws(() => normalizePlanCatalog({ basic: { ...PLANS.basic } }, 'free'), /default plan "free" is missing/);
  assert.throws(
    () => normalizePlanCatalog({ free: { ...PLANS.free, price: -1 } }, 'free'),
    /price must be a finite non-negative number/,
  );
  assert.throws(
    () => normalizePlanCatalog({ free: { ...PLANS.free, limits: { products: { max: 1, period: 'day' } } } }, 'free'),
    /period must be one of/,
  );
  assert.throws(
    () => normalizePlanCatalog({ free: { ...PLANS.free, limits: { products: { max: -1, period: 'total' } } } }, 'free'),
    /max must be an integer/,
  );
  const unsafe = {};
  Object.defineProperty(unsafe, '__proto__', { value: { max: 1, period: 'total' }, enumerable: true });
  assert.throws(
    () => normalizePlanCatalog({ free: { ...PLANS.free, limits: unsafe } }, 'free'),
    /is invalid/,
  );
});

test('las operaciones de límites validan clave, cantidad y topes en cero', async () => {
  const service = new LimitsService();
  const originalFindById = User.findById;
  User.findById = () => ({
    select() {
      return { lean: async () => ({ limitUsage: { plan: { code: 'basic' } } }) };
    },
  });
  try {
    assert.throws(() => validateLimitKey('__proto__'), (error) => error.code === 'INVALID_LIMIT_KEY');
    assert.throws(() => validateLimitKey('bad key'), (error) => error.code === 'INVALID_LIMIT_KEY');
    assert.throws(() => validateLimitAmount(-1), (error) => error.code === 'INVALID_LIMIT_AMOUNT');
    assert.throws(() => validateLimitAmount(1.5), (error) => error.code === 'INVALID_LIMIT_AMOUNT');
    await assert.rejects(
      () => service.assertCanCreate(42, 'bad key'),
      (error) => error.code === 'INVALID_LIMIT_KEY',
    );
    await assert.rejects(
      () => service.assertCanConsume(42, 'products', -2),
      (error) => error.code === 'INVALID_LIMIT_AMOUNT',
    );
    await assert.rejects(
      () => service.assertWithinCap(42, 'batch', 11),
      (error) => error.code === 'PLAN_LIMIT_REACHED',
    );
    await assert.doesNotReject(() => service.assertWithinCap(42, 'batch', 10));
    // Un tenant sin límite definido para la clave no queda bloqueado.
    await assert.doesNotReject(() => service.assertCanCreate(42, 'employees'));
  } finally {
    User.findById = originalFindById;
  }
});

test('las instrucciones de pago usan el .env y extraen la referencia del token', () => {
  const service = new PaymentsService();
  const instructions = service.getInstructions({ id: 1, userId: 42 });
  assert.deepEqual(instructions, {
    provider: 'nequi',
    providerLabel: 'Nequi',
    phone: '300 123 4567',
    reference: '42',
    configured: true,
    instructions: 'Realiza una consignación por Nequi y escribe la referencia en la descripción.',
  });
  assert.equal(JSON.stringify(instructions).toLowerCase().includes('userid'), false);
});

test('el validador de pagos acepta el payload interno y rechaza montos/estado inválidos', () => {
  const valid = paymentCreateSchema.validate({
    userId: 42,
    planCode: 'basic',
    planName: 'Básico',
    period: '2026-12',
    amount: 3500,
    currency: 'COP',
    status: 'paid',
    method: 'nequi',
    reference: 'REF-1',
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.sanitized.currency, 'COP');
  const invalid = paymentCreateSchema.validate({ userId: 42, planCode: 'basic', amount: 0 });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.some((error) => error.field === 'amount'));
});
