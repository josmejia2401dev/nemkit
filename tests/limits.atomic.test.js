'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { configureFoundation } = require('../src/modules/foundation/context');
const { BUSINESS_TIMEZONE } = require('../src/modules/foundation/foundation.constants');

const PLANS = {
  free: {
    code: 'free',
    name: 'Gratuito',
    price: 0,
    currency: 'COP',
    limits: {
      contacts: { max: 2, period: 'total' },
      customers: { max: 2, period: 'month' },
      products: { max: 2, period: 'total' },
    },
    caps: {},
    features: {},
  },
};

let productCount = 0;

configureFoundation({
  env: {},
  logger: { info() {}, warn() {}, error() {}, debug() {} },
  plans: PLANS,
  counters: { products: async () => productCount },
});

const User = require('../src/modules/foundation/users/users.model');
const { LimitsService } = require('../src/modules/foundation/limits/limits.service');

function currentPeriod() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
}

function getPath(doc, path) {
  return path.split('.').reduce((value, part) => (value == null ? undefined : value[part]), doc);
}

function setPath(doc, path, value) {
  const parts = path.split('.');
  let current = doc;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (current[parts[i]] == null || typeof current[parts[i]] !== 'object') {
      current[parts[i]] = {};
    }
    current = current[parts[i]];
  }
  current[parts[parts.length - 1]] = value;
}

function matchesFilter(doc, filter) {
  return Object.entries(filter).every(([key, condition]) => {
    if (key === '$or') return condition.some((sub) => matchesFilter(doc, sub));
    const value = getPath(doc, key);
    if (condition && typeof condition === 'object' && !(condition instanceof Date) && !Array.isArray(condition)) {
      if (Object.prototype.hasOwnProperty.call(condition, '$exists')) {
        if ((value !== undefined) !== condition.$exists) return false;
      }
      if (Object.prototype.hasOwnProperty.call(condition, '$ne')) {
        if (value === condition.$ne) return false;
      }
      if (Object.prototype.hasOwnProperty.call(condition, '$lte')) {
        if (typeof value !== 'number' || value > condition.$lte) return false;
      }
      if (Object.prototype.hasOwnProperty.call(condition, '$lt')) {
        if (value === undefined || value === null || !(value < condition.$lt)) return false;
      }
      if (Object.prototype.hasOwnProperty.call(condition, '$gt')) {
        if (value === undefined || value === null || !(value > condition.$gt)) return false;
      }
      return true;
    }
    return value === condition;
  });
}

function evalExpr(expr, doc) {
  if (typeof expr === 'string' && expr.startsWith('$')) return getPath(doc, expr.slice(1));
  if (expr && typeof expr === 'object') {
    if (Array.isArray(expr.$ifNull)) {
      const [first, fallback] = expr.$ifNull;
      const value = evalExpr(first, doc);
      return value === undefined || value === null ? evalExpr(fallback, doc) : value;
    }
    if (Array.isArray(expr.$subtract)) {
      const [left, right] = expr.$subtract;
      return (evalExpr(left, doc) ?? 0) - (evalExpr(right, doc) ?? 0);
    }
    if (Array.isArray(expr.$max)) {
      return Math.max(...expr.$max.map((item) => evalExpr(item, doc)));
    }
  }
  return expr;
}

function applyUpdate(doc, update) {
  if (Array.isArray(update)) {
    for (const stage of update) {
      if (!stage.$set) continue;
      const entries = Object.entries(stage.$set);
      for (const [path, expr] of entries) {
        setPath(doc, path, evalExpr(expr, doc));
      }
    }
    return;
  }
  if (update.$inc) {
    for (const [path, amount] of Object.entries(update.$inc)) {
      const current = getPath(doc, path);
      setPath(doc, path, (typeof current === 'number' ? current : 0) + amount);
    }
  }
  if (update.$set) {
    for (const [path, value] of Object.entries(update.$set)) {
      setPath(doc, path, value);
    }
  }
}

function fakeCollection(doc) {
  return {
    calls: [],
    async updateOne(filter, update) {
      this.calls.push({ filter, update });
      if (!matchesFilter(doc, filter)) return { matchedCount: 0, modifiedCount: 0 };
      applyUpdate(doc, update);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async findOneAndUpdate(filter, update, options) {
      this.calls.push({ filter, update, options, findOneAndUpdate: true });
      if (!matchesFilter(doc, filter)) return null;
      applyUpdate(doc, update);
      return structuredClone(doc);
    },
  };
}

async function withUserDoc(doc, fn) {
  const originalFindById = User.findById;
  const originalCollection = User.collection;
  const collection = fakeCollection(doc);
  User.findById = () => ({
    select() {
      return { lean: async () => structuredClone(doc) };
    },
  });
  User.collection = collection;
  try {
    return await fn(collection);
  } finally {
    User.findById = originalFindById;
    User.collection = originalCollection;
  }
}

function freeUser(overrides = {}) {
  const period = currentPeriod();
  return {
    _id: 7,
    limitUsage: {
      plan: { code: 'free' },
      used: { period, values: {} },
      reservations: {},
      ...overrides,
    },
  };
}

test('withLimitSlot mensual reserva cupo, libera si fn falla y respeta el máximo', async () => {
  const doc = freeUser();
  await withUserDoc(doc, async () => {
    const service = new LimitsService();
    const result = await service.withLimitSlot(7, 'customers', async () => 'created');
    assert.equal(result, 'created');
    assert.equal(doc.limitUsage.used.values.customers, 1);

    await assert.rejects(
      () => service.withLimitSlot(7, 'customers', async () => { throw new Error('boom'); }),
      /boom/,
    );
    assert.equal(doc.limitUsage.used.values.customers, 1);

    await service.withLimitSlot(7, 'customers', async () => 'second');
    assert.equal(doc.limitUsage.used.values.customers, 2);

    let called = false;
    await assert.rejects(
      () => service.withLimitSlot(7, 'customers', async () => { called = true; }),
      (error) => error.statusCode === 409
        && error.code === 'PLAN_LIMIT_REACHED'
        && error.message.includes('2/2 customers'),
    );
    assert.equal(called, false);
    assert.equal(doc.limitUsage.used.values.customers, 2);
  });
});

test('withLimitSlot mensual reinicia periodo vencido antes de reservar', async () => {
  const doc = freeUser({
    used: { period: '2000-01', values: { customers: 99 } },
  });
  await withUserDoc(doc, async () => {
    const service = new LimitsService();
    await service.withLimitSlot(7, 'customers', async () => true);
    assert.equal(doc.limitUsage.used.period, currentPeriod());
    assert.equal(doc.limitUsage.used.values.customers, 1);
  });
});

test('withLimitSlot total reserva, cuenta en vivo y libera la reserva', async () => {
  const doc = freeUser();
  await withUserDoc(doc, async (collection) => {
    const service = new LimitsService();
    productCount = 1;
    await service.withLimitSlot(7, 'products', async () => 'ok');
    assert.equal(doc.limitUsage.reservations.products, 0);
    assert.equal(collection.calls.some((call) => call.findOneAndUpdate && call.options.returnDocument === 'after'), true);

    productCount = 2;
    let called = false;
    await assert.rejects(
      () => service.withLimitSlot(7, 'products', async () => { called = true; }),
      (error) => error.statusCode === 409
        && error.code === 'PLAN_LIMIT_REACHED'
        && error.message.includes('2/2 products'),
    );
    assert.equal(called, false);
    assert.equal(doc.limitUsage.reservations.products, 0);
  });
});

test('withLimitSlot sin límite definido o sin counter total ejecuta fn sin reservar', async () => {
  const doc = freeUser();
  await withUserDoc(doc, async (collection) => {
    const service = new LimitsService();
    assert.equal(await service.withLimitSlot(7, 'employees', async () => 'a'), 'a');
    assert.equal(await service.withLimitSlot(7, 'contacts', async () => 'b'), 'b');
    assert.equal(collection.calls.length, 0);
  });
});

test('consume y release operan de forma atómica solo sobre límites mensuales', async () => {
  const doc = freeUser();
  await withUserDoc(doc, async (collection) => {
    const service = new LimitsService();
    await service.consume(7, 'customers', 2);
    assert.equal(doc.limitUsage.used.values.customers, 2);

    await assert.rejects(
      () => service.consume(7, 'customers', 1),
      (error) => error.code === 'PLAN_LIMIT_REACHED'
        && error.message.includes('2/2 customers'),
    );
    assert.equal(doc.limitUsage.used.values.customers, 2);

    await service.release(7, 'customers', 1);
    assert.equal(doc.limitUsage.used.values.customers, 1);
    await service.release(7, 'customers', 5);
    assert.equal(doc.limitUsage.used.values.customers, 0);

    const callsBeforeNoop = collection.calls.length;
    await service.consume(7, 'products', 1);
    await service.release(7, 'products', 1);
    await service.consume(7, 'unknown', 1);
    assert.equal(collection.calls.length, callsBeforeNoop);
  });
});

test('withLimitSlot total libera una reserva abandonada más antigua que el lease', async () => {
  const stale = freeUser({
    reservations: { products: 2 },
    reservedAt: { products: new Date(Date.now() - 10 * 60 * 1000) },
  });
  await withUserDoc(stale, async () => {
    const service = new LimitsService();
    productCount = 0;
    assert.equal(await service.withLimitSlot(7, 'products', async () => 'ok'), 'ok');
    assert.equal(stale.limitUsage.reservations.products, 0);
  });

  const fresh = freeUser({
    reservations: { products: 2 },
    reservedAt: { products: new Date() },
  });
  await withUserDoc(fresh, async () => {
    const service = new LimitsService();
    productCount = 0;
    await assert.rejects(
      () => service.withLimitSlot(7, 'products', async () => 'no'),
      (error) => error.statusCode === 409 && error.code === 'PLAN_LIMIT_REACHED',
    );
    assert.equal(fresh.limitUsage.reservations.products, 2);
  });
});
