'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { configureFoundation } = require('../src/modules/foundation/context');

const PLANS = {
  free: {
    code: 'free', name: 'Gratuito', price: 0, currency: 'COP',
    limits: { products: { max: 70, period: 'total' } },
    caps: {},
    features: { productPhotos: 1, productsWithImages: 20, maxImageBytes: 1048576 },
  },
  basic: {
    code: 'basic', name: 'Básico', price: 6500, currency: 'COP',
    limits: { products: { max: 140, period: 'total' } },
    caps: {},
    features: { productPhotos: 3, productsWithImages: 49, maxImageBytes: 1048576 },
  },
};

configureFoundation({
  env: {},
  logger: { info() {}, warn() {}, error() {}, debug() {} },
  plans: PLANS,
  counters: { products: async () => 0 },
});

const User = require('../src/modules/foundation/users/users.model');
const { LimitsService } = require('../src/modules/foundation/limits/limits.service');

test('getPlans y getPlan exponen features por plan sin mutar el catálogo', () => {
  const service = new LimitsService();
  const plans = service.getPlans();
  assert.equal(plans.length, 2);
  assert.deepEqual(plans.find((plan) => plan.code === 'free').features, {
    productPhotos: 1,
    productsWithImages: 20,
    maxImageBytes: 1048576,
  });
  assert.deepEqual(service.getPlan('basic').features, {
    productPhotos: 3,
    productsWithImages: 49,
    maxImageBytes: 1048576,
  });
  plans[0].features.productPhotos = 99;
  assert.equal(service.getPlans()[0].features.productPhotos, 1);
});

test('getFeatures resuelve el plan guardado del tenant', async () => {
  const originalFindById = User.findById;
  User.findById = () => ({
    select() {
      return { lean: async () => ({ limitUsage: { plan: { code: 'basic' } } }) };
    },
  });
  try {
    const service = new LimitsService();
    const result = await service.getFeatures(42);
    assert.equal(result.plan.code, 'basic');
    assert.equal(result.features.productPhotos, 3);
    assert.equal(result.features.productsWithImages, 49);
  } finally {
    User.findById = originalFindById;
  }
});

test('setPlan rechaza planes desconocidos y actualiza el código válido', async () => {
  const originalUpdateOne = User.updateOne;
  let updated = null;
  User.updateOne = async (filter, update) => {
    updated = { filter, update };
    return { matchedCount: 1 };
  };
  const originalFindById = User.findById;
  User.findById = () => ({
    select() {
      return { lean: async () => ({ limitUsage: { plan: { code: 'free' } } }) };
    },
  });
  try {
    const service = new LimitsService();
    assert.throws(() => service.getPlan('premium'), (error) => error.code === 'INVALID_PLAN');
    const result = await service.setPlan(42, 'free');
    assert.equal(updated.filter._id, 42);
    assert.equal(updated.update.$set['limitUsage.plan.code'], 'free');
    assert.equal(result.plan.code, 'free');
  } finally {
    User.updateOne = originalUpdateOne;
    User.findById = originalFindById;
  }
});
