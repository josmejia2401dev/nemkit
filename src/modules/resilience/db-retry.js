'use strict';

const {
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_RETRY_MARGIN_MS,
  DEFAULT_RETRY_BASE_DELAY_MS,
  DEFAULT_RETRY_MAX_DELAY_MS,
  DEFAULT_RETRY_BACKOFF_FACTOR,
  DEFAULT_MIN_REMAINING_MS,
} = require('./constants');

/**
 * Error operativo para señalar que Mongo no está listo todavía. Es reintentable
 * hasta agotar el presupuesto del request.
 */
class DbNotReadyError extends Error {
  constructor(message = 'MongoDB connection is not ready') {
    super(message);
    this.name = 'DbNotReadyError';
    this.code = 'DB_NOT_READY';
    this.isOperational = true;
  }
}

const RETRYABLE_ERROR_NAMES = new Set([
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoServerSelectionError',
  'MongooseServerSelectionError',
  'MongoTimeoutError',
  'MongoTopologyClosedError',
  'MongoTopologyDescriptionChangedError',
  'MongoPoolClearedError',
  'MongoPoolClosedError',
  'MongoNotConnectedError',
  'MongoClientClosedError',
  'MongoServerClosedError',
  'MongoWaitQueueTimeoutError',
  'DbNotReadyError',
]);

const RETRYABLE_CODES = new Set([
  'DB_NOT_READY',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
]);

const RETRYABLE_MESSAGE_PATTERNS = [
  'buffering timed out',
  'server selection timed out',
  'connection is closed',
  'connection closed',
  'topology is closed',
  'client must be connected',
  'client was closed',
  'not connected',
  'replica set no primary',
];

/**
 * Clasifica si un error es una falla de conexión/red hacia MongoDB que puede
 * reintentarse. Nunca reintenta errores de validación, duplicados ni errores de
 * comandos devueltos por el servidor (esas operaciones ya llegaron a Mongo).
 *
 * @param {Error & { name?: string, code?: string|number, message?: string }} error
 * @returns {boolean}
 */
function isRetryableDbError(error) {
  if (!error || typeof error !== 'object') return false;
  if (error.code === 11000) return false;
  if (['ValidationError', 'CastError', 'DocumentNotFoundError'].includes(error.name)) return false;
  if (RETRYABLE_ERROR_NAMES.has(error.name)) return true;
  if (typeof error.code === 'string' && RETRYABLE_CODES.has(error.code)) return true;
  if (Array.isArray(error.errors)) {
    return error.errors.some((inner) => isRetryableDbError(inner));
  }
  const message = String(error.message ?? '').toLowerCase();
  return RETRYABLE_MESSAGE_PATTERNS.some((pattern) => message.includes(pattern));
}

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function resolveStartedAt(explicit) {
  const numeric = Number(explicit);
  if (explicit !== undefined && explicit !== null && Number.isFinite(numeric) && numeric >= 0) {
    return numeric;
  }
  try {
    // Require diferido para evitar ciclos con observabilidad.
    const { RequestContext } = require('../observability/request-context');
    const requestStartedAt = RequestContext.getStartedAtMs?.();
    if (Number.isFinite(requestStartedAt) && requestStartedAt > 0) return requestStartedAt;
  } catch { /* fuera de un request */ }
  return Date.now();
}

/**
 * Calcula el presupuesto de reintento a partir del timeout del request.
 * El deadline de reintento es `startedAt + timeoutMs - marginMs`; nunca se
 * programa un nuevo intento en los segundos finales del margen.
 *
 * @param {Object} [options]
 * @param {number} [options.timeoutMs=45000] — timeout total del request (Express)
 * @param {number} [options.marginMs=5000] — margen de seguridad antes del timeout
 * @param {number} [options.startedAt] — epoch ms de inicio (por defecto inicio del request)
 * @returns {{ timeoutMs:number, marginMs:number, retryWindowMs:number, startedAt:number, deadlineAt:number }}
 */
function resolveRetryBudget(options = {}) {
  const timeoutMs = positiveInteger(options.timeoutMs, DEFAULT_REQUEST_TIMEOUT_MS);
  let marginMs = Number(options.marginMs);
  if (!Number.isFinite(marginMs) || marginMs < 0) marginMs = DEFAULT_RETRY_MARGIN_MS;
  marginMs = Math.floor(marginMs);
  // Siempre debe quedar una ventana positiva para el primer intento.
  if (marginMs >= timeoutMs) marginMs = Math.max(0, timeoutMs - 1);
  const retryWindowMs = timeoutMs - marginMs;
  const startedAt = resolveStartedAt(options.startedAt);
  return { timeoutMs, marginMs, retryWindowMs, startedAt, deadlineAt: startedAt + retryWindowMs };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

function annotateError(error, info) {
  if (!error || typeof error !== 'object') return error;
  try {
    Object.defineProperty(error, 'resilience', {
      value: info,
      enumerable: false,
      configurable: true,
    });
  } catch { /* error congelado */ }
  return error;
}

/**
 * Ejecuta una operación con reintentos custom ante fallas de conexión a BD.
 *
 * Sin librerías externas: backoff exponencial acotado, presupuesto ligado al
 * inicio del request y corte antes del timeout de Express (con margen).
 *
 * @template T
 * @param {(context: { attempt:number, startedAt:number, deadlineAt:number, remainingMs:number, timeoutMs:number, marginMs:number }) => Promise<T>} operation
 * @param {Object} [options]
 * @param {number} [options.timeoutMs]
 * @param {number} [options.marginMs]
 * @param {number} [options.startedAt]
 * @param {number} [options.baseDelayMs]
 * @param {number} [options.maxDelayMs]
 * @param {number} [options.backoffFactor]
 * @param {number} [options.minRemainingMs] — ventana mínima tras el backoff antes del deadline
 * @param {number} [options.maxAttempts=Infinity]
 * @param {(error:Error)=>boolean} [options.shouldRetry]
 * @param {(info:{ error:Error, attempt:number, delayMs:number, elapsedMs:number, remainingMs:number })=>void} [options.onRetry]
 * @param {() => number} [options.now]
 * @param {(ms:number) => Promise<void>} [options.sleep]
 * @returns {Promise<T>}
 */
async function withDbRetry(operation, options = {}) {
  if (typeof operation !== 'function') {
    throw new TypeError('withDbRetry requires an operation function');
  }
  const { timeoutMs, marginMs, startedAt, deadlineAt } = resolveRetryBudget(options);
  const baseDelayMs = positiveInteger(options.baseDelayMs, DEFAULT_RETRY_BASE_DELAY_MS);
  const maxDelayMs = Math.max(
    baseDelayMs,
    positiveInteger(options.maxDelayMs, DEFAULT_RETRY_MAX_DELAY_MS),
  );
  const backoffFactor = Number(options.backoffFactor) > 1
    ? Number(options.backoffFactor)
    : DEFAULT_RETRY_BACKOFF_FACTOR;
  const minRemainingMs = positiveInteger(options.minRemainingMs, DEFAULT_MIN_REMAINING_MS);
  const rawMaxAttempts = Number(options.maxAttempts);
  const maxAttempts = Number.isFinite(rawMaxAttempts) && rawMaxAttempts >= 1
    ? Math.floor(rawMaxAttempts)
    : Infinity;
  const shouldRetry = typeof options.shouldRetry === 'function'
    ? options.shouldRetry
    : isRetryableDbError;
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const sleepFn = typeof options.sleep === 'function' ? options.sleep : sleep;

  let attempt = 0;
  while (true) {
    attempt += 1;
    const remainingMs = Math.max(0, deadlineAt - now());
    try {
      return await operation({
        attempt,
        startedAt,
        deadlineAt,
        remainingMs,
        timeoutMs,
        marginMs,
      });
    } catch (error) {
      const nowMs = now();
      const elapsedMs = Math.max(0, nowMs - startedAt);
      const retryable = shouldRetry(error);
      const delayMs = Math.min(
        maxDelayMs,
        Math.round(baseDelayMs * (backoffFactor ** (attempt - 1))),
      );

      let canRetry = retryable && attempt < maxAttempts && nowMs < deadlineAt;
      if (canRetry && nowMs + delayMs + minRemainingMs > deadlineAt) {
        canRetry = false;
      }

      if (!canRetry) {
        throw annotateError(error, {
          attempts: attempt,
          elapsedMs,
          timeoutMs,
          marginMs,
          retryWindowMs: timeoutMs - marginMs,
          deadlineAt,
          retryExhausted: retryable,
          retryable,
        });
      }

      if (typeof options.onRetry === 'function') {
        try {
          options.onRetry({
            error,
            attempt,
            delayMs,
            elapsedMs,
            remainingMs: Math.max(0, deadlineAt - nowMs),
          });
        } catch { /* logging nunca rompe el flujo */ }
      }
      await sleepFn(delayMs);
    }
  }
}

module.exports = {
  DbNotReadyError,
  isRetryableDbError,
  resolveRetryBudget,
  withDbRetry,
  sleep,
};
