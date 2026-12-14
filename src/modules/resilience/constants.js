'use strict';

/**
 * Parámetros del patrón de resiliencia de base de datos.
 *
 * El request HTTP tiene un timeout duro de 45 s (Express). Los reintentos por
 * fallo de conexión a MongoDB se ejecutan con un margen de seguridad para no
 * iniciar un intento en el segundo 44/45 que casi seguro será cortado por el
 * timeout del request. Con los valores por defecto el presupuesto de reintento
 * es de 40 s (45 s - 5 s).
 */
const DEFAULT_REQUEST_TIMEOUT_MS = 45_000;
const DEFAULT_RETRY_MARGIN_MS = 5_000;
const DEFAULT_RETRY_WINDOW_MS = DEFAULT_REQUEST_TIMEOUT_MS - DEFAULT_RETRY_MARGIN_MS;
const DEFAULT_RETRY_BASE_DELAY_MS = 1_000;
const DEFAULT_RETRY_MAX_DELAY_MS = 5_000;
const DEFAULT_RETRY_BACKOFF_FACTOR = 2;
/** Tiempo mínimo que debe quedar antes del deadline para lanzar otro intento. */
const DEFAULT_MIN_REMAINING_MS = 500;

module.exports = {
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_RETRY_MARGIN_MS,
  DEFAULT_RETRY_WINDOW_MS,
  DEFAULT_RETRY_BASE_DELAY_MS,
  DEFAULT_RETRY_MAX_DELAY_MS,
  DEFAULT_RETRY_BACKOFF_FACTOR,
  DEFAULT_MIN_REMAINING_MS,
};
