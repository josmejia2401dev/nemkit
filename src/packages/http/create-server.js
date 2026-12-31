'use strict';

const http = require('http');
const { DEFAULT_REQUEST_TIMEOUT_MS } = require('../core/resilience/constants');

/**
 * @module core/createServer
 *
 * Bootstrap del servidor HTTP con:
 * - Conexión a MongoDB (retry)
 * - Graceful shutdown (SIGTERM, SIGINT)
 * - Forced shutdown después de 10s si graceful falla
 */

/**
 * @param {Object} params
 * @param {import('express').Application} params.app
 * @param {import('../adapters/mongo/mongo-client').MongoClient} params.mongo
 * @param {Object} [params.logger]
 * @param {number} [params.port=3000]
 * @param {string} [params.host='localhost']
 * @param {number} [params.requestTimeoutMs=45000] — timeout duro HTTP (recepción y request)
 * @param {number} [params.shutdownTimeoutMs=10000] — tiempo máximo del apagado forzado
 * @returns {Promise<http.Server>}
 */
const createServer = async ({
  app,
  mongo,
  logger,
  port = 3000,
  host = 'localhost',
  requestTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  shutdownTimeoutMs = 10000,
}) => {
  const log = logger ?? null;
  const emit = (level, event, meta = {}) => {
    if (!log) return;
    if (typeof log.event === 'function') log.event(level, event, meta);
    else log[level]?.(event, { event, ...meta });
  };
  const startedAt = Date.now();
  const server = http.createServer(app);
  // Alinea el timeout del servidor HTTP con el timeout de Express (45 s).
  if (Number(requestTimeoutMs) > 0) {
    server.requestTimeout = requestTimeoutMs;
    server.headersTimeout = requestTimeoutMs;
  }

  // Graceful shutdown
  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    const shutdownStartedAt = Date.now();
    emit('info', 'app.shutdown.started', { signal });

    server.close(async () => {
      try { await mongo.close(); } catch { /* ignore */ }
      emit('info', 'app.shutdown.completed', {
        signal,
        durationMs: Date.now() - shutdownStartedAt,
      });
      process.exit(0);
    });

    setTimeout(() => {
      emit('error', 'app.shutdown.forced', {
        signal,
        durationMs: Date.now() - shutdownStartedAt,
      });
      process.exit(1);
    }, Math.max(1, Number(shutdownTimeoutMs) || 10000)).unref();
  };

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));

  try {
    emit('info', 'app.starting', { port, host });
    await mongo.connect({ timeoutMs: Number(requestTimeoutMs) > 0 ? requestTimeoutMs : undefined });

    return await new Promise((resolve, reject) => {
      server.listen(port, host, () => {
        emit('info', 'app.started', {
          port,
          host,
          environment: process.env.NODE_ENV ?? null,
          startupMs: Date.now() - startedAt,
        });
        resolve(server);
      });
      server.on('error', reject);
    });
  } catch (error) {
    emit('error', 'app.startup.failed', { error: error?.message ?? String(error) });
    throw error;
  }
};

module.exports = { createServer };
