'use strict';

const { createClient } = require('redis');

const DEFAULT_OPTIONS = Object.freeze({
  defaultTtlSeconds: 60,
  connectTimeoutMs: 1500,
  commandTimeoutMs: 100,
  circuitFailures: 3,
  circuitOpenMs: 60_000,
  probeIntervalMs: 30_000,
});

const STATES = Object.freeze({
  DISABLED: 'disabled',
  CONNECTING: 'connecting',
  ONLINE: 'online',
  DEGRADED: 'degraded',
  OPEN: 'open',
  CLOSED: 'closed',
});

function withTimeout(promise, ms, message = 'Redis command timed out') {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), Math.max(1, ms));
    if (timer.unref) timer.unref();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Cliente Redis resiliente para cache de lectura.
 *
 * Reglas:
 * - `setIfAbsent` usa SET NX EX: nunca sobrescribe una clave existente.
 * - Si Redis no está listo, los comandos fallan de inmediato y el llamador
 *   debe continuar contra MongoDB.
 * - El circuit breaker evita esperar el cold start de Render en cada request.
 */
class RedisCache {
  #client = null;
  #options;
  #logger;
  #prefix;
  #state = STATES.DISABLED;
  #connecting = null;
  #failures = 0;
  #openUntil = 0;
  #probeTimer = null;
  #pendingDeletes = new Set();
  #closed = false;
  #stats = {
    hits: 0,
    misses: 0,
    fallbacks: 0,
    errors: 0,
    sets: 0,
    deletes: 0,
  };

  constructor(options = {}) {
    this.#options = {
      ...DEFAULT_OPTIONS,
      ...options,
      defaultTtlSeconds: positiveNumber(options.defaultTtlSeconds, DEFAULT_OPTIONS.defaultTtlSeconds),
      connectTimeoutMs: positiveNumber(options.connectTimeoutMs, DEFAULT_OPTIONS.connectTimeoutMs),
      commandTimeoutMs: positiveNumber(options.commandTimeoutMs, DEFAULT_OPTIONS.commandTimeoutMs),
      circuitFailures: positiveNumber(options.circuitFailures, DEFAULT_OPTIONS.circuitFailures),
      circuitOpenMs: positiveNumber(options.circuitOpenMs, DEFAULT_OPTIONS.circuitOpenMs),
      probeIntervalMs: positiveNumber(options.probeIntervalMs, DEFAULT_OPTIONS.probeIntervalMs),
    };
    this.#logger = options.logger ?? null;
    this.#prefix = String(options.prefix ?? '').replace(/:+$/, '');
    this.#state = this.#options.enabled === false || !options.url
      ? STATES.DISABLED
      : STATES.CONNECTING;
  }

  get enabled() {
    return this.#state !== STATES.DISABLED && this.#state !== STATES.CLOSED;
  }

  status() {
    if (!this.enabled) return this.#state;
    if (Date.now() < this.#openUntil) return STATES.OPEN;
    if (this.#client?.isReady) return STATES.ONLINE;
    return this.#state;
  }

  stats() {
    return {
      ...this.#stats,
      status: this.status(),
      circuitOpenUntil: this.#openUntil || null,
      failures: this.#failures,
    };
  }

  async connect() {
    if (!this.enabled || this.#closed) return false;
    if (this.#client?.isReady) {
      this.#state = STATES.ONLINE;
      return true;
    }
    if (this.#connecting) return this.#connecting;

    this.#state = STATES.CONNECTING;
    this.#connecting = this.#open().finally(() => {
      this.#connecting = null;
    });
    return this.#connecting;
  }

  async get(key) {
    const value = await this.#command((client) => client.get(this.#key(key)));
    if (value == null) {
      this.#stats.misses += 1;
      return null;
    }
    try {
      this.#stats.hits += 1;
      return JSON.parse(value);
    } catch {
      this.#stats.errors += 1;
      await this.del(key);
      return null;
    }
  }

  /** Crea la clave solo si no existe. Devuelve true si la creó. */
  async setIfAbsent(key, value, ttlSeconds = this.#options.defaultTtlSeconds) {
    if (value === undefined || value === null) return false;
    const ttl = positiveNumber(ttlSeconds, this.#options.defaultTtlSeconds);
    const payload = JSON.stringify(value);
    const result = await this.#command(
      (client) => client.set(this.#key(key), payload, { NX: true, EX: ttl }),
    );
    if (result === 'OK') {
      this.#stats.sets += 1;
      return true;
    }
    return false;
  }

  async del(key) {
    if (!this.#canUse()) {
      this.#queueDelete(key);
      this.#stats.fallbacks += 1;
      return false;
    }
    const result = await this.#command((client) => client.del(this.#key(key)));
    if (typeof result !== 'number') {
      this.#queueDelete(key);
      return false;
    }
    this.#stats.deletes += result;
    return result > 0;
  }

  async delMany(keys = []) {
    const list = keys.filter(Boolean);
    if (list.length === 0) return 0;
    if (!this.#canUse()) {
      list.forEach((key) => this.#queueDelete(key));
      this.#stats.fallbacks += list.length;
      return 0;
    }
    const result = await this.#command((client) => client.del(list.map((key) => this.#key(key))));
    if (typeof result !== 'number') {
      list.forEach((key) => this.#queueDelete(key));
      return 0;
    }
    this.#stats.deletes += result;
    return result;
  }

  /**
   * Lectura cache-first con fallback transparente a la fuente.
   * Si Redis no responde, `load` se ejecuta igual y no se escribe cache.
   */
  async readThrough({ key, ttlSeconds, load, shouldCache }) {
    const cached = await this.get(key);
    if (cached !== null) return cached;

    const value = await load();
    if (value === undefined || value === null) return value;
    if (shouldCache && !shouldCache(value)) return value;

    await this.setIfAbsent(key, value, ttlSeconds);
    return value;
  }

  async close() {
    this.#closed = true;
    this.#clearProbe();
    if (this.#client?.isOpen) {
      await this.#client.quit().catch(() => undefined);
    }
    this.#client = null;
    this.#state = STATES.CLOSED;
  }

  // ── Internos ──────────────────────────────────────────────────────────────

  #key(key) {
    const value = String(key ?? '').replace(/^:+/, '');
    return this.#prefix ? `${this.#prefix}:${value}` : value;
  }

  async #open() {
    try {
      this.#client = this.#createClient();
      await withTimeout(
        this.#client.connect(),
        this.#options.connectTimeoutMs + 250,
        'Redis connection timed out',
      );
      this.#markOnline();
      return true;
    } catch (error) {
      this.#state = STATES.DEGRADED;
      this.#stats.errors += 1;
      this.#log('warn', 'cache.redis.unavailable', {
        error: error.message,
      });
      this.#scheduleProbe();
      return false;
    }
  }

  #createClient() {
    const client = createClient({
      url: this.#options.url,
      disableOfflineQueue: true,
      socket: {
        connectTimeout: this.#options.connectTimeoutMs,
        reconnectStrategy: (retries) => {
          if (this.#closed) return false;
          return Math.min(500 * 2 ** Math.min(retries, 5), 30_000);
        },
      },
    });

    client.on('ready', () => this.#markOnline());
    client.on('end', () => {
      if (!this.#closed) {
        this.#state = STATES.DEGRADED;
        this.#scheduleProbe();
      }
    });
    client.on('error', (error) => {
      this.#stats.errors += 1;
      this.#log('debug', 'cache.redis.error', { error: error.message });
    });

    return client;
  }

  async #command(operation) {
    if (!this.#canUse()) {
      this.#stats.fallbacks += 1;
      return undefined;
    }

    try {
      return await withTimeout(
        operation(this.#client),
        this.#options.commandTimeoutMs,
        'Redis command timed out',
      );
    } catch (error) {
      this.#registerFailure(error);
      return undefined;
    }
  }

  #canUse() {
    if (!this.enabled || this.#closed || !this.#client?.isReady) return false;
    if (Date.now() < this.#openUntil) return false;
    return true;
  }

  #registerFailure(error) {
    this.#stats.errors += 1;
    this.#failures += 1;
    if (this.#failures >= this.#options.circuitFailures) {
      this.#openCircuit(error);
    }
  }

  #openCircuit(error) {
    const wasOpen = Date.now() < this.#openUntil;
    this.#openUntil = Date.now() + this.#options.circuitOpenMs;
    this.#state = STATES.OPEN;
    if (!wasOpen) {
      this.#log('warn', 'cache.redis.circuit_open', {
        error: error?.message,
        openMs: this.#options.circuitOpenMs,
      });
    }
    this.#scheduleProbe();
  }

  #markOnline() {
    this.#failures = 0;
    this.#openUntil = 0;
    this.#state = STATES.ONLINE;
    this.#clearProbe();
    this.#flushPendingDeletes();
  }

  #scheduleProbe() {
    if (this.#closed || !this.enabled || this.#probeTimer) return;
    const untilOpen = Math.max(0, this.#openUntil - Date.now());
    const delay = Math.min(this.#options.probeIntervalMs, untilOpen || this.#options.probeIntervalMs);
    this.#probeTimer = setTimeout(() => {
      this.#probeTimer = null;
      this.#probe();
    }, delay);
    if (this.#probeTimer.unref) this.#probeTimer.unref();
  }

  async #probe() {
    if (this.#closed || !this.enabled) return;
    try {
      if (!this.#client?.isOpen) {
        await this.connect();
        return;
      }
      await withTimeout(
        this.#client.ping(),
        this.#options.commandTimeoutMs,
        'Redis probe timed out',
      );
      this.#markOnline();
    } catch (error) {
      this.#state = STATES.DEGRADED;
      this.#stats.errors += 1;
      this.#openUntil = Date.now() + this.#options.circuitOpenMs;
      this.#scheduleProbe();
      this.#log('debug', 'cache.redis.probe_failed', { error: error.message });
    }
  }


  #queueDelete(key) {
    const value = String(key ?? '');
    if (!value) return;
    if (this.#pendingDeletes.size >= 1000) {
      const oldest = this.#pendingDeletes.values().next().value;
      this.#pendingDeletes.delete(oldest);
    }
    this.#pendingDeletes.add(value);
  }

  async #flushPendingDeletes() {
    if (!this.#client?.isReady || this.#pendingDeletes.size === 0) return;
    const keys = [...this.#pendingDeletes];
    this.#pendingDeletes.clear();
    try {
      await withTimeout(
        this.#client.del(keys.map((key) => this.#key(key))),
        this.#options.commandTimeoutMs,
        'Redis pending delete timed out',
      );
      this.#stats.deletes += keys.length;
    } catch {
      keys.forEach((key) => this.#queueDelete(key));
    }
  }

  #clearProbe() {
    if (this.#probeTimer) {
      clearTimeout(this.#probeTimer);
      this.#probeTimer = null;
    }
  }

  #log(level, event, meta = {}) {
    if (!this.#logger) return;
    if (typeof this.#logger.event === 'function') {
      this.#logger.event(level, event, { module: 'cache', ...meta });
    } else {
      this.#logger[level]?.(event, { event, module: 'cache', ...meta });
    }
  }
}

function positiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function createRedisCache(options = {}) {
  return new RedisCache(options);
}

module.exports = { RedisCache, createRedisCache, REDIS_CACHE_STATES: STATES };
