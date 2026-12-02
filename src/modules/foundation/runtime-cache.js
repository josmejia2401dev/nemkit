'use strict';

const crypto = require('crypto');
const { createMemoryCache } = require('./internal');

/**
 * Cache en memoria para lecturas de foundation (panel de plataforma y
 * catálogos). Es deliberadamente local al proceso: los TTL son cortos y toda
 * mutación del panel invalida las claves afectadas.
 */
const cache = createMemoryCache({
  maxSize: 1000,
  defaultTtlMs: 30_000,
  policy: 'LRU',
});

/** Devuelve el valor cacheado o ejecuta `load` y lo guarda. */
async function remembered(key, ttlMs, load) {
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const value = await load();
  if (value !== undefined && value !== null) cache.set(key, value, { ttlMs });
  return value;
}

function invalidate(key) {
  cache.del(key);
}

/** Invalida todas las claves que empiezan por el prefijo indicado. */
function invalidatePrefix(prefix) {
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) cache.del(key);
  }
}

/** Hash estable para claves con filtros/paginación. */
function queryHash(value) {
  return crypto
    .createHash('sha1')
    .update(stableStringify(value ?? {}))
    .digest('hex')
    .slice(0, 16);
}

function stableStringify(value) {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (value instanceof RegExp) return JSON.stringify(value.toString());
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

module.exports = {
  remembered,
  invalidate,
  invalidatePrefix,
  queryHash,
};
