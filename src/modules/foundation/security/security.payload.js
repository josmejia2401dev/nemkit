'use strict';

/** Valida `req.body` con un schema y responde 400 si falla. */
function payload(schema, req, res) {
  const result = schema.check(req.body ?? {}, req);
  if (result.errorResponse) {
    res.status(400).json(result.errorResponse);
    return null;
  }
  return result.sanitized;
}

module.exports = { payload };
