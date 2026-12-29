'use strict';

const { DEFAULT_REQUEST_TIMEOUT_MS } = require('../../core/resilience/constants');
const { HttpError } = require('../../core/errors');

/**
 * Middleware de timeout duro del request HTTP (Express): 45 s por defecto.
 * Marca `req.requestStartedAt` para que el patrón de reintento a BD use el
 * mismo reloj y nunca reinicie su ventana en cada operación.
 *
 * @param {{ timeoutMs?: number }} [options]
 * @returns {import('express').RequestHandler}
 */
function createRequestTimeoutMiddleware(options = {}) {
  const parsed = Number(options.timeoutMs);
  const timeoutMs = Number.isFinite(parsed) && parsed > 0
    ? Math.floor(parsed)
    : DEFAULT_REQUEST_TIMEOUT_MS;

  return (req, res, next) => {
    req.requestStartedAt = Date.now();
    let done = false;

    const timer = setTimeout(() => {
      if (done || res.headersSent || res.writableEnded) return;
      done = true;
      const error = new HttpError(504, 'Request timeout', { code: 'REQUEST_TIMEOUT' });
      try {
        next(error);
      } catch {
        if (!res.writableEnded) res.destroy();
      }
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    const clear = () => {
      done = true;
      clearTimeout(timer);
    };
    res.once('finish', clear);
    res.once('close', clear);
    next();
  };
}

module.exports = { createRequestTimeoutMiddleware };
