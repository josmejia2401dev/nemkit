'use strict';

const { HttpError } = require('./internal');

function paginationOptions(query = {}) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  if (query.search !== undefined && (typeof query.search !== 'string' || query.search.length > 100)) {
    throw HttpError.badRequest('search must be a string of at most 100 characters');
  }
  const search = query.search?.trim() ? escapeRegex(query.search.trim()) : null;
  return { page, limit, search };
}

function escapeRegex(value) {
  return String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Convierte un id de ruta a entero positivo o lanza 400. */
function positiveInteger(value, field) {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw HttpError.badRequest(`${field} must be a positive integer`);
  return n;
}

module.exports = { paginationOptions, escapeRegex, positiveInteger };
