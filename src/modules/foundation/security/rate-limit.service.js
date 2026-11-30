'use strict';

/**
 * Rate limiter de ventana fija en memoria.
 *
 * El MVP corre una instancia por API (Render/Compose). Si más adelante hay
 * varias réplicas, se puede sustituir por un contador distribuido en Redis sin
 * cambiar la interfaz `hit()`.
 */
class RateLimitService {
  constructor() {
    this.buckets = new Map();
    this.hits = 0;
  }

  /**
   * Registra un intento y decide si está permitido.
   *
   * @param {string} key — clave lógica (ip, email, subred, etc.)
   * @param {{limit:number, windowMs:number}} options
   * @returns {{allowed:boolean, count:number, retryAfterSeconds:number}}
   */
  hit(key, { limit, windowMs }) {
    const now = Date.now();
    const bucket = this.buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      this.#prune(now);
      return { allowed: true, count: 1, retryAfterSeconds: 0 };
    }

    bucket.count += 1;
    const allowed = bucket.count <= limit;
    return {
      allowed,
      count: bucket.count,
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  /** Limpia contadores vencidos sin recorrer el mapa en cada request. */
  #prune(now) {
    this.hits += 1;
    if (this.hits % 500 !== 0 && this.buckets.size < 5000) return;
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }

  /** Solo para pruebas. */
  reset() {
    this.buckets.clear();
    this.hits = 0;
  }
}

module.exports = { RateLimitService, rateLimitService: new RateLimitService() };
