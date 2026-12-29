'use strict';

const { HttpError } = require('../../core/errors');

/**
 * Middleware de resiliencia de conexión a BD.
 *
 * Antes de entrar a las rutas comprueba que Mongo esté listo. Si no lo está,
 * `mongo.ensureConnected` reintenta con el mismo presupuesto del request
 * (timeout Express - margen de seguridad) hasta reconectar o agotar la ventana.
 * Las rutas de salud deben montarse antes (o excluirse con `skipPaths`).
 *
 * @param {Object} options
 * @param {import('../../adapters/mongo/mongo-client').MongoClient} options.mongo
 * @param {Object} [options.logger]
 * @param {number} [options.timeoutMs]
 * @param {number} [options.marginMs]
 * @param {string[]} [options.skipPaths]
 * @returns {import('express').RequestHandler}
 */
function createDbResilienceMiddleware(options = {}) {
  const { mongo, logger } = options;
  if (!mongo || typeof mongo.ensureConnected !== 'function') {
    throw new TypeError('createDbResilienceMiddleware requires a mongo client with ensureConnected()');
  }
  const skipPaths = new Set(options.skipPaths ?? []);

  return async (req, _res, next) => {
    if (req.method === 'OPTIONS' || skipPaths.has(req.path)) return next();
    try {
      if (typeof mongo.isReady === 'function' && mongo.isReady()) return next();
      await mongo.ensureConnected({
        timeoutMs: options.timeoutMs,
        marginMs: options.marginMs,
        startedAt: req.requestStartedAt ?? undefined,
      });
      return next();
    } catch (error) {
      logger?.warn?.('Database unavailable after retry budget', {
        path: req.path,
        method: req.method,
        attempts: error?.resilience?.attempts ?? null,
        elapsedMs: error?.resilience?.elapsedMs ?? null,
        error: error?.message,
      });
      const unavailable = new HttpError(503, 'Database connection unavailable', {
        code: 'DB_UNAVAILABLE',
      });
      unavailable.cause = error;
      return next(unavailable);
    }
  };
}

module.exports = { createDbResilienceMiddleware };
