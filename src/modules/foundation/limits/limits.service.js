'use strict';

const { HttpError, metricsRegistry } = require('../internal');
const {
  LIMIT_PERIOD,
  BUSINESS_TIMEZONE,
  PLANS,
  DEFAULT_PLAN,
  LIMIT_LABELS,
} = require('../foundation.constants');
const { getCounters, getPlans } = require('../context');
const { logEvent } = require('../event-log');
const User = require('../users/users.model');
const {
  normalizePlanCatalog,
  validateLimitKey,
  validateLimitAmount,
  validatePlanCode,
} = require('./limits.validator');

const catalogCache = new WeakMap();
const RESERVATION_LEASE_MS = 5 * 60 * 1000;

/** Catálogo validado y cacheado por identidad del objeto inyectado. */
function planCatalog() {
  const raw = getPlans() ?? PLANS;
  if (raw && typeof raw === 'object') {
    const cached = catalogCache.get(raw);
    if (cached) return cached;
    const normalized = normalizePlanCatalog(raw, DEFAULT_PLAN);
    catalogCache.set(raw, normalized);
    return normalized;
  }
  return normalizePlanCatalog(raw, DEFAULT_PLAN);
}

/** Periodo mensual actual (`YYYY-MM`) en la zona horaria del negocio. */
function currentPeriod() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
}

/** Normaliza a un número de uso válido (nunca negativo ni NaN). */
function normalizeUsed(value) {
  const used = Number(value);
  return Number.isFinite(used) && used > 0 ? used : 0;
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object ?? {}, key);
}

class LimitsService {
  /**
   * Resuelve el plan del usuario desde el catálogo validado. Acepta documentos
   * viejos donde `limitUsage.plan` era un string y documentos sin `limitUsage`.
   */
  resolvePlan(user) {
    const plans = planCatalog();
    const stored = user?.limitUsage?.plan;
    const rawCode = typeof stored === 'string' ? stored : stored?.code;
    const code = validatePlanCode(rawCode);
    return (code && hasOwn(plans, code) ? plans[code] : null) ?? plans[DEFAULT_PLAN];
  }

  #features(plan) {
    return { ...(plan.features ?? {}) };
  }

  #planInfo(plan) {
    return {
      code: plan.code,
      name: plan.name,
      price: plan.price,
      currency: plan.currency,
      description: plan.description ?? '',
      available: plan.available !== false,
    };
  }

  #publicPlan(plan) {
    return {
      ...this.#planInfo(plan),
      limits: Object.fromEntries(
        Object.entries(plan.limits ?? {}).map(([key, config]) => [
          key,
          { max: config.max, period: config.period },
        ]),
      ),
      caps: { ...(plan.caps ?? {}) },
      features: this.#features(plan),
    };
  }

  /** Catálogo de planes disponibles (precio, límites, topes y features). */
  getPlans() {
    const catalog = planCatalog();
    return Object.values(catalog).map((plan) => this.#publicPlan(plan));
  }

  /** Uso real del tenant según la periodicidad de cada límite. */
  async getLimitUsage(userId) {
    const user = await User.findById(userId).select('limitUsage').lean();
    const plan = this.resolvePlan(user);
    const period = currentPeriod();
    const monthlyUsed = this.#monthlyUsed(user, period);
    const totalUsed = await this.#countTotals(userId, plan);

    const limits = {};
    for (const [key, config] of Object.entries(plan.limits)) {
      const used = config.period === LIMIT_PERIOD.MONTH
        ? normalizeUsed(monthlyUsed[key])
        : normalizeUsed(totalUsed[key]);
      limits[key] = {
        max: config.max,
        used,
        remaining: Math.max(0, config.max - used),
        period: config.period,
      };
    }

    return {
      plan: this.#planInfo(plan),
      period,
      limits,
      caps: { ...(plan.caps ?? {}) },
      features: this.#features(plan),
    };
  }

  /** Capacidades vigentes del plan del tenant (fotos, toggles, etc.). */
  async getFeatures(userId) {
    const user = await User.findById(userId).select('limitUsage.plan').lean();
    const plan = this.resolvePlan(user);
    return {
      plan: this.#planInfo(plan),
      features: this.#features(plan),
    };
  }

  /** Resuelve un plan del catálogo por código (útil para bajas de plan). */
  getPlan(code) {
    const plans = planCatalog();
    const normalizedCode = validatePlanCode(code);
    if (!normalizedCode || !hasOwn(plans, normalizedCode)) {
      throw new HttpError(400, `Unknown plan: ${code}`, { code: 'INVALID_PLAN' });
    }
    return this.#publicPlan(plans[normalizedCode]);
  }

  /** Cambia el código de plan del tenant (activación manual / baja controlada). */
  async setPlan(userId, code) {
    const plan = this.getPlan(code);
    await User.updateOne(
      { _id: userId },
      { $set: { 'limitUsage.plan.code': plan.code, 'limitUsage.used.period': currentPeriod(), 'limitUsage.used.values': {} } },
    );
    return this.getFeatures(userId);
  }

  /** Error uniforme de límite de plan alcanzado. */
  #limitReached(plan, limitKey, used, max) {
    logEvent('warn', 'limits.reached', {
      plan: plan.code,
      limitKey,
      used,
      max,
    });
    metricsRegistry.counter('limits_reached_total', { key: limitKey, plan: plan.code });
    return new HttpError(
      409,
      `Límite del plan ${plan.name} alcanzado: ${used}/${max} ${LIMIT_LABELS[limitKey] ?? limitKey}`,
      { code: 'PLAN_LIMIT_REACHED' },
    );
  }

  async #resolveUserPlan(userId) {
    const user = await User.findById(userId).select('limitUsage').lean();
    return { user, plan: this.resolvePlan(user) };
  }

  #limitConfig(plan, limitKey) {
    return hasOwn(plan.limits, limitKey) ? plan.limits[limitKey] : null;
  }

  #userKey(user, userId) {
    return user?._id ?? userId;
  }

  /** Reinicio perezoso del periodo mensual, atómico vía filtro condicional. */
  async #resetMonthlyPeriod(_id, period) {
    await User.collection.updateOne(
      { _id, 'limitUsage.used.period': { $ne: period } },
      {
        $set: {
          'limitUsage.used.period': period,
          'limitUsage.used.values': {},
          'limitUsage.used.updatedAt': new Date(),
        },
      },
    );
  }

  /**
   * Reserva `amount` unidades de un límite mensual solo si caben en el cupo.
   * Usa el driver nativo porque `used.values` es Mixed y no debe castearse.
   */
  async #reserveMonthlyUsage(_id, limitKey, period, amount, max) {
    const path = `limitUsage.used.values.${limitKey}`;
    const result = await User.collection.updateOne(
      {
        _id,
        'limitUsage.used.period': period,
        $or: [
          { [path]: { $exists: false } },
          { [path]: { $lte: max - amount } },
        ],
      },
      {
        $inc: { [path]: amount },
        $set: { 'limitUsage.used.updatedAt': new Date() },
      },
    );
    return Boolean(result && result.matchedCount === 1);
  }

  /** Libera unidades de un límite mensual del periodo indicado sin bajar de 0. */
  async #releaseMonthlyUsage(_id, limitKey, period, amount = 1) {
    const path = `limitUsage.used.values.${limitKey}`;
    await User.collection.updateOne(
      { _id, 'limitUsage.used.period': period },
      [{
        $set: {
          [path]: {
            $max: [0, { $subtract: [{ $ifNull: [`$${path}`, 0] }, amount] }],
          },
        },
      }],
    );
  }

  /** Incrementa la reserva temporal de un límite total y devuelve el total reservado. */
  async #reserveTotalSlot(_id, limitKey) {
    const path = `limitUsage.reservations.${limitKey}`;
    const reservedAtPath = `limitUsage.reservedAt.${limitKey}`;
    const cutoff = new Date(Date.now() - RESERVATION_LEASE_MS);
    await User.collection.updateOne(
      {
        _id,
        $or: [
          { [reservedAtPath]: { $lt: cutoff } },
          { [path]: { $gt: 0 }, [reservedAtPath]: null },
        ],
      },
      { $set: { [path]: 0, [reservedAtPath]: null } },
    );
    const updated = await User.collection.findOneAndUpdate(
      { _id },
      { $inc: { [path]: 1 }, $set: { [reservedAtPath]: new Date() } },
      { returnDocument: 'after', projection: { [path]: 1 } },
    );
    const document = updated && typeof updated === 'object' && 'value' in updated ? updated.value : updated;
    return normalizeUsed(document?.limitUsage?.reservations?.[limitKey]);
  }

  /** Devuelve la reserva temporal de un límite total sin bajar de 0. */
  async #releaseTotalSlot(_id, limitKey) {
    const path = `limitUsage.reservations.${limitKey}`;
    await User.collection.updateOne(
      { _id },
      [{
        $set: {
          [path]: {
            $max: [0, { $subtract: [{ $ifNull: [`$${path}`, 0] }, 1] }],
          },
        },
      }],
    );
  }

  /** Corta la creación cuando el tenant ya alcanzó el límite del plan. */
  async assertCanCreate(userId, key) {
    const limitKey = validateLimitKey(key);
    const usage = await this.getLimitUsage(userId);
    const current = hasOwn(usage.limits, limitKey) ? usage.limits[limitKey] : null;
    if (!current) return;

    if (current.used >= current.max) {
      throw this.#limitReached(usage.plan, limitKey, current.used, current.max);
    }
  }

  /** Corta una operación que consume `amount` unidades del límite indicado. */
  async assertCanConsume(userId, key, amount = 1) {
    const limitKey = validateLimitKey(key);
    const amountValue = validateLimitAmount(amount, 'amount');
    const usage = await this.getLimitUsage(userId);
    const current = hasOwn(usage.limits, limitKey) ? usage.limits[limitKey] : null;
    if (!current) return;

    if (current.used + amountValue > current.max) {
      throw this.#limitReached(usage.plan, limitKey, current.used, current.max);
    }
  }

  /**
   * Reserva atómicamente cupo para una creación y ejecuta `fn` solo si cabe.
   * Mensual: incrementa `used.values` con filtro condicional nativo y lo
   * devuelve si `fn` falla. Total: suma una reserva temporal, cuenta en vivo
   * con el counter configurado y libera la reserva en `finally`.
   */
  async withLimitSlot(userId, key, fn) {
    const limitKey = validateLimitKey(key);
    const { user, plan } = await this.#resolveUserPlan(userId);
    const config = this.#limitConfig(plan, limitKey);
    if (!config) return fn();

    const _id = this.#userKey(user, userId);

    if (config.period === LIMIT_PERIOD.MONTH) {
      const period = currentPeriod();
      await this.#resetMonthlyPeriod(_id, period);
      if (1 > config.max) {
        const used = normalizeUsed(this.#monthlyUsed(user, period)[limitKey]);
        throw this.#limitReached(plan, limitKey, used, config.max);
      }
      const reserved = await this.#reserveMonthlyUsage(_id, limitKey, period, 1, config.max);
      if (!reserved) {
        const used = normalizeUsed(this.#monthlyUsed(user, period)[limitKey]);
        throw this.#limitReached(plan, limitKey, used, config.max);
      }
      try {
        return await fn();
      } catch (error) {
        await this.#releaseMonthlyUsage(_id, limitKey, period);
        throw error;
      }
    }

    if (config.period === LIMIT_PERIOD.TOTAL) {
      const counters = getCounters();
      const counter = counters?.[limitKey];
      if (typeof counter !== 'function') return fn();

      const reserved = await this.#reserveTotalSlot(_id, limitKey);
      let released = false;
      const release = async () => {
        if (released) return;
        released = true;
        await this.#releaseTotalSlot(_id, limitKey);
      };
      try {
        const live = normalizeUsed(await counter(userId));
        if (live + reserved > config.max) {
          await release();
          throw this.#limitReached(plan, limitKey, live, config.max);
        }
        return await fn();
      } finally {
        await release();
      }
    }

    return fn();
  }

  /**
   * Reserva atómica de consumo para límites mensuales. No-op para límites no
   * definidos o totales. Si no cabe lanza 409 PLAN_LIMIT_REACHED.
   */
  async consume(userId, key, amount = 1) {
    const limitKey = validateLimitKey(key);
    const amountValue = validateLimitAmount(amount, 'amount');
    const { user, plan } = await this.#resolveUserPlan(userId);
    const config = this.#limitConfig(plan, limitKey);
    if (!config || config.period !== LIMIT_PERIOD.MONTH || amountValue === 0) return;

    const period = currentPeriod();
    const _id = this.#userKey(user, userId);
    await this.#resetMonthlyPeriod(_id, period);
    if (amountValue > config.max) {
      const used = normalizeUsed(this.#monthlyUsed(user, period)[limitKey]);
      throw this.#limitReached(plan, limitKey, used, config.max);
    }
    const reserved = await this.#reserveMonthlyUsage(_id, limitKey, period, amountValue, config.max);
    if (!reserved) {
      const used = normalizeUsed(this.#monthlyUsed(user, period)[limitKey]);
      throw this.#limitReached(plan, limitKey, used, config.max);
    }
  }

  /** Devuelve unidades consumidas en el periodo mensual actual (no-op si no aplica). */
  async release(userId, key, amount = 1) {
    const limitKey = validateLimitKey(key);
    const amountValue = validateLimitAmount(amount, 'amount');
    const { user, plan } = await this.#resolveUserPlan(userId);
    const config = this.#limitConfig(plan, limitKey);
    if (!config || config.period !== LIMIT_PERIOD.MONTH || amountValue === 0) return;

    const period = currentPeriod();
    const _id = this.#userKey(user, userId);
    await this.#releaseMonthlyUsage(_id, limitKey, period, amountValue);
  }

  /** Corte de un tope por petición definido por el plan del proyecto. */
  async assertWithinCap(userId, capKey, amount) {
    const key = validateLimitKey(capKey);
    const amountValue = validateLimitAmount(amount, 'amount');
    const usage = await this.getLimitUsage(userId);
    if (!hasOwn(usage.caps, key)) return;
    const max = usage.caps[key];
    if (amountValue > max) {
      throw new HttpError(
        409,
        `Límite del plan ${usage.plan.name} alcanzado: ${amountValue}/${max} ${key}`,
        { code: 'PLAN_LIMIT_REACHED' },
      );
    }
  }

  /**
   * Suma consumo a un límite mensual. Es un no-op para límites totales.
   * El reinicio es perezoso: si cambió el mes, primero se limpian los valores.
   */
  async recordUsage(userId, key, amount = 1) {
    const limitKey = validateLimitKey(key);
    const amountValue = validateLimitAmount(amount, 'amount');
    const user = await User.findById(userId).select('limitUsage.plan').lean();
    const plan = this.resolvePlan(user);
    const config = hasOwn(plan.limits, limitKey) ? plan.limits[limitKey] : null;
    if (!config || config.period !== LIMIT_PERIOD.MONTH || amountValue === 0) return;

    const period = currentPeriod();
    await User.updateOne(
      { _id: userId, 'limitUsage.used.period': { $ne: period } },
      {
        $set: {
          'limitUsage.used.period': period,
          'limitUsage.used.values': {},
          'limitUsage.used.updatedAt': new Date(),
        },
      },
    );
    await User.updateOne(
      { _id: userId },
      {
        $inc: { [`limitUsage.used.values.${limitKey}`]: amountValue },
        $set: { 'limitUsage.used.updatedAt': new Date() },
      },
    );
  }

  /** Valores mensuales guardados, solo si pertenecen al periodo actual. */
  #monthlyUsed(user, period) {
    const used = user?.limitUsage?.used;
    if (!used || used.period !== period || !used.values) return {};
    return used.values;
  }

  /** Cuenta en vivo los límites con periodo `total` definidos por el plan. */
  async #countTotals(userId, plan) {
    const counters = getCounters();
    const keys = Object.keys(plan.limits).filter(
      (key) => plan.limits[key].period === LIMIT_PERIOD.TOTAL && typeof counters[key] === 'function',
    );
    const entries = await Promise.all(
      keys.map(async (key) => [key, await counters[key](userId)]),
    );
    return Object.fromEntries(entries);
  }
}

module.exports = { LimitsService, limitsService: new LimitsService(), planCatalog };
