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
  const log = logger ?? console;
  const server = http.createServer(app);
  // Alinea el timeout del servidor HTTP con el timeout de Express (45 s).
  if (Number(requestTimeoutMs) > 0) {
    server.requestTimeout = requestTimeoutMs;
    server.headersTimeout = requestTimeoutMs;
  }

  // Graceful shutdown
  const shutdown = async (signal) => {
    log.info?.(`${signal} received, shutting down...`);

    server.close(async () => {
      try { await mongo.close(); } catch { /* ignore */ }
      log.info?.('Server closed gracefully');
      process.exit(0);
    });

    setTimeout(() => {
      log.error?.('Forced shutdown after timeout');
      process.exit(1);
    }, Math.max(1, Number(shutdownTimeoutMs) || 10000)).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // Connect database
  log.info?.('Connecting to MongoDB...');
  await mongo.connect({ timeoutMs: Number(requestTimeoutMs) > 0 ? requestTimeoutMs : undefined });

  // Start listening
  return new Promise((resolve, reject) => {
    server.listen(port, host, () => {
      log.info?.(`Server running at http://${host}:${port}`);
      resolve(server);
    });
    server.on('error', reject);
  });
};

module.exports = { createServer };
