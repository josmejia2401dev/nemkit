'use strict';

const { HttpError } = require('../internal');
const {
  LIMIT_PERIOD,
  BUSINESS_TIMEZONE,
  PLANS,
  DEFAULT_PLAN,
  LIMIT_LABELS,
} = require('../foundation.constants');
const { getCounters, getPlans } = require('../context');
const User = require('../users/users.model');

/** Plan catalog resolved from the project (defaults to the bundled catalog). */
function planCatalog() {
  return getPlans() ?? PLANS;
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

class LimitsService {
  /**
   * Resuelve el plan del usuario desde el catálogo. Acepta documentos viejos
   * donde `limitUsage.plan` era un string y documentos sin `limitUsage`.
   */
  resolvePlan(user) {
    const plans = planCatalog();
    const stored = user?.limitUsage?.plan;
    const code = typeof stored === 'string' ? stored : stored?.code;
    return plans[code] ?? plans[DEFAULT_PLAN];
  }

  /** Copia inmutable de las capacidades numéricas/booleanas del plan. */
  #features(plan) {
    return { ...(plan.features ?? {}) };
  }

  /** Resumen público del plan (sin exponer campos internos). */
  #planInfo(plan) {
    return {
      code: plan.code,
      name: plan.name,
      price: plan.price,
      currency: plan.currency,
    };
  }

  /** Catálogo de planes disponibles (precio, límites, topes y features). */
  getPlans() {
    return Object.values(planCatalog()).map((plan) => ({
      ...this.#planInfo(plan),
      limits: Object.fromEntries(
        Object.entries(plan.limits).map(([key, config]) => [
          key,
          { max: config.max, period: config.period },
        ]),
      ),
      caps: { ...(plan.caps ?? {}) },
      features: this.#features(plan),
    }));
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
    const plan = planCatalog()[code];
    if (!plan) throw new HttpError(400, `Unknown plan: ${code}`, { code: 'INVALID_PLAN' });
    return {
      ...this.#planInfo(plan),
      limits: Object.fromEntries(
        Object.entries(plan.limits).map(([key, config]) => [
          key,
          { max: config.max, period: config.period },
        ]),
      ),
      features: this.#features(plan),
    };
  }

  /** Cambia el código de plan del tenant (activación manual / baja controlada). */
  async setPlan(userId, code) {
    const plan = planCatalog()[code];
    if (!plan) throw new HttpError(400, `Unknown plan: ${code}`, { code: 'INVALID_PLAN' });
    await User.updateOne(
      { _id: userId },
      { $set: { 'limitUsage.plan.code': plan.code, 'limitUsage.used.period': currentPeriod(), 'limitUsage.used.values': {} } },
    );
    return this.getFeatures(userId);
  }

  /** Corta la creación cuando el tenant ya alcanzó el límite del plan. */
  async assertCanCreate(userId, key) {
    const usage = await this.getLimitUsage(userId);
    const current = usage.limits[key];
    if (!current) return;

    if (current.used >= current.max) {
      throw new HttpError(
        409,
        `Límite del plan ${usage.plan.name} alcanzado: ${current.used}/${current.max} ${LIMIT_LABELS[key] ?? key}`,
        { code: 'PLAN_LIMIT_REACHED' },
      );
    }
  }

  /** Corta una operación que consume `amount` unidades del límite indicado. */
  async assertCanConsume(userId, key, amount = 1) {
    const usage = await this.getLimitUsage(userId);
    const current = usage.limits[key];
    if (!current) return;

    if (current.used + amount > current.max) {
      throw new HttpError(
        409,
        `Límite del plan ${usage.plan.name} alcanzado: ${current.used}/${current.max} ${LIMIT_LABELS[key] ?? key}`,
        { code: 'PLAN_LIMIT_REACHED' },
      );
    }
  }

  /** Corte de un tope por petición definido por el plan del proyecto. */
  async assertWithinCap(userId, capKey, amount) {
    const usage = await this.getLimitUsage(userId);
    const max = usage.caps[capKey];
    if (max && amount > max) {
      throw new HttpError(
        409,
        `Límite del plan ${usage.plan.name} alcanzado: ${amount}/${max} ${capKey}`,
        { code: 'PLAN_LIMIT_REACHED' },
      );
    }
  }

  /**
   * Suma consumo a un límite mensual. Es un no-op para límites totales.
   * El reinicio es perezoso: si cambió el mes, primero se limpian los valores.
   */
  async recordUsage(userId, key, amount = 1) {
    const user = await User.findById(userId).select('limitUsage.plan').lean();
    const plan = this.resolvePlan(user);
    const config = plan.limits[key];
    if (!config || config.period !== LIMIT_PERIOD.MONTH) return;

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
        $inc: { [`limitUsage.used.values.${key}`]: amount },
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

module.exports = { LimitsService, limitsService: new LimitsService() };
