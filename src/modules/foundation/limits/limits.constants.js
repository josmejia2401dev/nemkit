"use strict";

/** Periodicidad de un límite: tope de existencia o consumo mensual. */
const LIMIT_PERIOD = Object.freeze({
  TOTAL: "total",
  MONTH: "month",
});

/** Zona horaria que define el corte del mes para los límites mensuales. */
const BUSINESS_TIMEZONE = "America/Bogota";

/**
 * Catálogo de respaldo. Cada proyecto define su catálogo real de planes y lo
 * inyecta en `createFoundation({ plans })`. El usuario guarda únicamente el
 * código del plan en `limitUsage.plan.code`, de modo que cualquier cambio se
 * refleja sin migrar datos.
 *
 * El fallback no declara límites de dominio: `nemkit` no debe conocer qué
 * recursos limita cada producto (API keys, notificaciones, ventas, etc.).
 */
const PLANS = Object.freeze({
  free: Object.freeze({
    code: "free",
    name: "Gratuito",
    price: 0,
    currency: "COP",
    limits: Object.freeze({}),
    caps: Object.freeze({}),
  }),
});

/** Plan por defecto y fallback para documentos sin `limitUsage`. */
const DEFAULT_PLAN = "free";

/** Etiquetas de respaldo. El proyecto puede sobrescribirlas en su catálogo. */
const LIMIT_LABELS = Object.freeze({});

module.exports = {
  LIMIT_PERIOD,
  BUSINESS_TIMEZONE,
  PLANS,
  DEFAULT_PLAN,
  LIMIT_LABELS,
};
