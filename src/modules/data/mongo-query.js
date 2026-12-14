'use strict';

/** Timeout de query por defecto (se puede definir en .env como MONGODB_QUERY_TIMEOUT_MS). */
function resolveDefaultQueryTimeoutMs() {
  const value = Number(process.env.MONGODB_QUERY_TIMEOUT_MS);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 30000;
}

/** Aplica el timeout a consultas y agregaciones Mongoose. */
function applyMongoTimeout(operation, timeoutMs = resolveDefaultQueryTimeoutMs()) {
  if (!timeoutMs || timeoutMs <= 0) return operation;

  if (typeof operation?.maxTimeMS === 'function') {
    return operation.maxTimeMS(timeoutMs);
  }

  if (typeof operation?.option === 'function') {
    return operation.option({ maxTimeMS: timeoutMs });
  }

  throw new TypeError('Mongo operation does not support maxTimeMS');
}

module.exports = { applyMongoTimeout, resolveDefaultQueryTimeoutMs };
