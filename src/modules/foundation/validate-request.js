'use strict';

/** Valida `data` con un schema y responde 400 si falla; devuelve lo sanitizado. */
function check(schema, data, req, res) {
  const result = schema.check(data ?? {}, req);
  if (result.errorResponse) {
    res.status(400).json(result.errorResponse);
    return null;
  }
  return result.sanitized;
}

module.exports = { check };
