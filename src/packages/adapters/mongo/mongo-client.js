'use strict';

const mongoose = require('mongoose');
const { withDbRetry, isRetryableDbError, DbNotReadyError, sleep } = require('../../core/resilience/db-retry');
const {
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_RETRY_MARGIN_MS,
  DEFAULT_RETRY_BASE_DELAY_MS,
  DEFAULT_RETRY_MAX_DELAY_MS,
} = require('../../core/resilience/constants');

/**
 * @module core/MongoClient
 *
 * Singleton Mongoose con patrón de resiliencia custom (sin librerías externas):
 * reintenta la conexión mientras el presupuesto del request (45 s - margen de
 * 5 s = 40 s) siga vigente; nunca programa un intento en los segundos finales.
 */

const READY_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

class MongoClient {
  #ready = false;
  #logger;
  #opts;

  /**
   * @param {Object} options
   * @param {string} options.uri — MongoDB connection string (OBLIGATORIO)
   * @param {Object} [options.logger]
   * @param {number} [options.maxRetries=Infinity] — tope opcional de intentos (el presupuesto de tiempo manda)
   * @param {number} [options.retryDelayMs=1000] — backoff base
   * @param {number} [options.maxRetryDelayMs=5000] — backoff máximo
   * @param {number} [options.retryMinRemainingMs=500] — ventana mínima antes del deadline
   * @param {number} [options.requestTimeoutMs=45000] — timeout del request
   * @param {number} [options.retryMarginMs=5000] — margen antes del timeout
   * @param {number} [options.serverSelectionTimeoutMS=20000]
   * @param {number} [options.connectTimeoutMS=25000]
   * @param {number} [options.socketTimeoutMS=45000]
   * @param {number} [options.bufferTimeoutMs=10000]
   * @param {number} [options.maxPoolSize=10]
   * @param {number} [options.minPoolSize=1]
   * @param {boolean} [options.tls=false]
   * @param {boolean} [options.tlsAllowInvalidCertificates=false]
   * @param {boolean} [options.useServerApi=false]
   */
  constructor(options = {}) {
    if (!options.uri) throw new Error('MongoClient: uri is required');

    this.#opts = {
      maxRetries: Infinity,
      retryDelayMs: DEFAULT_RETRY_BASE_DELAY_MS,
      maxRetryDelayMs: DEFAULT_RETRY_MAX_DELAY_MS,
      retryMinRemainingMs: 500,
      requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
      retryMarginMs: DEFAULT_RETRY_MARGIN_MS,
      serverSelectionTimeoutMS: 20000,
      connectTimeoutMS: 25000,
      socketTimeoutMS: 45000,
      bufferTimeoutMs: 10000,
      maxPoolSize: 10,
      minPoolSize: 1,
      tls: false,
      tlsAllowInvalidCertificates: false,
      useServerApi: false,
      ...options,
    };

    this.#logger = options.logger?.child?.({ module: 'mongo' }) ?? null;
    this.#registerEvents();
  }

  #registerEvents() {
    mongoose.connection.on('connected', () => {
      this.#ready = true;
      this.#log('info', 'db.mongo.connected');
    });

    mongoose.connection.on('reconnected', () => {
      this.#ready = true;
      this.#log('info', 'db.mongo.reconnected');
    });

    mongoose.connection.on('error', (err) => {
      this.#ready = false;
      this.#log('error', 'db.mongo.error', { error: err.message });
    });

    mongoose.connection.on('disconnected', () => {
      this.#ready = false;
      this.#log('warn', 'db.mongo.disconnected');
    });
  }

  #connectionOptions(deadlineAt) {
    const { maxPoolSize, minPoolSize, tls, tlsAllowInvalidCertificates, useServerApi } = this.#opts;
    const remainingMs = Math.max(1000, deadlineAt - Date.now());
    const connectionOptions = {
      maxPoolSize,
      minPoolSize,
      // Acota cada intento al presupuesto restante para no pasarse del margen.
      serverSelectionTimeoutMS: Math.max(500, Math.min(this.#opts.serverSelectionTimeoutMS, remainingMs)),
      connectTimeoutMS: Math.max(500, Math.min(this.#opts.connectTimeoutMS, remainingMs)),
      socketTimeoutMS: this.#opts.socketTimeoutMS,
      bufferTimeoutMS: this.#opts.bufferTimeoutMs,
      // Node 18.13+ defaults autoSelectFamily to true (Happy Eyeballs:
      // races IPv4/IPv6). In containers and networks that advertise IPv6
      // but don't route it well (Docker, Render), this causes intermittent
      // connection failures with Atlas ("ReplicaSetNoPrimary"). Disabling
      // it forces a stable single-stack connection.
      autoSelectFamily: false,
    };

    // Only set TLS options explicitly when TLS is requested. With a
    // "mongodb+srv://" URI, TLS is implied by the driver, and forcing
    // "tls: false" conflicts with it (causes SSL handshake errors).
    if (tls) {
      connectionOptions.tls = true;
      if (tlsAllowInvalidCertificates) {
        connectionOptions.tlsAllowInvalidCertificates = true;
      }
    }

    // serverApi.strict rejects any command outside the Stable API v1,
    // which can break connections/operations unexpectedly. Keep it opt-in.
    if (useServerApi) {
      connectionOptions.serverApi = {
        version: mongoose.mongo.ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
      };
    }
    return connectionOptions;
  }

  async #openOnce(deadlineAt) {
    const { uri } = this.#opts;
    try {
      await mongoose.connect(uri, this.#connectionOptions(deadlineAt));
      this.#ready = true;
      this.#log('info', 'db.mongo.ready');
      return true;
    } catch (err) {
      this.#ready = false;
      this.#log('error', 'db.mongo.connect.failed', { error: err.message });
      throw err;
    }
  }

  #retryOptions(options) {
    return {
      timeoutMs: options.timeoutMs ?? this.#opts.requestTimeoutMs,
      marginMs: options.marginMs ?? this.#opts.retryMarginMs,
      startedAt: options.startedAt,
      baseDelayMs: this.#opts.retryDelayMs,
      maxDelayMs: this.#opts.maxRetryDelayMs,
      minRemainingMs: this.#opts.retryMinRemainingMs,
      maxAttempts: this.#opts.maxRetries,
      onRetry: ({ error, attempt, delayMs, elapsedMs, remainingMs }) => {
        this.#log('warn', 'db.mongo.connect.retry', {
          delayMs,
          attempt,
          error: error?.message,
          elapsedMs,
          remainingMs,
        });
      },
    };
  }

  /**
   * Conecta al arranque con reintentos dentro del presupuesto de tiempo
   * (45 s - margen de 5 s = 40 s por defecto). Falla al agotar la ventana.
   */
  async connect(options = {}) {
    if (this.isReady()) return true;
    return withDbRetry(async ({ attempt, deadlineAt }) => {
      if (this.isReady()) return true;
      this.#log('info', 'db.mongo.connect.attempt', { attempt });
      return this.#openOnce(deadlineAt);
    }, {
      ...this.#retryOptions(options),
      shouldRetry: isRetryableDbError,
    });
  }

  /**
   * Garantiza conexión lista para atender una operación (p. ej. antes de una
   * ruta). Si la conexión se cayó, reintenta hasta el deadline del request.
   */
  async ensureConnected(options = {}) {
    if (this.isReady()) return true;
    return withDbRetry(async ({ attempt, deadlineAt }) => {
      if (this.isReady()) return true;
      const state = mongoose.connection.readyState;
      if (state === 1) return true;

      if (state === 2) {
        // El driver ya está reconectando: espera sin abrir otra conexión.
        const ready = await this.#waitFor(() => this.isReady(), Math.max(0, deadlineAt - Date.now()));
        if (ready) return true;
        throw new DbNotReadyError('MongoDB is still connecting');
      }

      if (state === 3) {
        await this.#waitFor(
          () => mongoose.connection.readyState === 0 || this.isReady(),
          Math.max(0, Math.min(1000, deadlineAt - Date.now())),
        );
        if (this.isReady()) return true;
      }

      this.#log('info', 'db.mongo.reconnect.attempt', { attempt });
      await this.#openOnce(deadlineAt);
      if (!this.isReady()) throw new DbNotReadyError();
      return true;
    }, {
      ...this.#retryOptions(options),
      shouldRetry: (error) => error instanceof DbNotReadyError || isRetryableDbError(error),
    });
  }

  async #waitFor(predicate, timeoutMs) {
    const end = Date.now() + Math.max(0, timeoutMs);
    while (Date.now() < end) {
      if (predicate()) return true;
      await sleep(Math.min(100, Math.max(1, end - Date.now())));
    }
    return predicate();
  }

  async close() {
    await mongoose.connection.close();
    this.#ready = false;
    this.#log('info', 'db.mongo.closed');
  }

  isReady() {
    return this.#ready && mongoose.connection.readyState === 1;
  }

  getStats() {
    const state = mongoose.connection.readyState;
    if (state !== 1) {
      return { connected: false, readyState: READY_STATES[state] ?? 'unknown' };
    }
    return { connected: true, readyState: 'connected' };
  }

  #log(level, event, meta = {}) {
    if (!this.#logger) return;
    if (typeof this.#logger.event === 'function') {
      this.#logger.event(level, event, meta);
    } else {
      this.#logger[level]?.(event, { event, ...meta });
    }
  }
}

module.exports = { MongoClient };
