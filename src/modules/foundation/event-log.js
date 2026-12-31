'use strict';

const { getLogger } = require('./context');

/** Emite un evento estructurado usando el logger de nemkit configurado por el proyecto. */
function logEvent(level, event, meta = {}) {
  try {
    const logger = getLogger();
    if (!logger) return;
    if (typeof logger.event === 'function') {
      logger.event(level, event, meta);
      return;
    }
    const method = logger[level] ?? logger.info;
    if (typeof method === 'function') method.call(logger, event, { event, ...meta });
  } catch {
    // El logger nunca debe tumbar la operación de negocio.
  }
}

module.exports = { logEvent };
