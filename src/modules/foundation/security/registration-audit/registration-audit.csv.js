'use strict';

const { AUDIT_EVENT, REVIEW_STATUS } = require('../shared/security.constants');

const CSV_HEADER = Object.freeze([
  'fecha', 'evento', 'decision', 'motivo', 'detalle', 'correo', 'dominio',
  'ip', 'subred', 'pais', 'captcha', 'senales', 'estado_revision',
]);

/** Escapa una celda CSV: comillas dobles y separadores. */
function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Fila CSV de un intento ya normalizado con `withDefaults`. */
function csvRow(row) {
  return [
    row.createdAt ? new Date(row.createdAt).toISOString() : '',
    row.eventType ?? AUDIT_EVENT.REGISTRATION,
    row.decision ?? '',
    row.reasonCode ?? '',
    row.reasonDetail ?? '',
    row.email ?? '',
    row.emailDomain ?? '',
    row.ip ?? '',
    row.subnet ?? '',
    row.country ?? '',
    row.captchaRequired ? (row.captchaSuccess ? 'ok' : row.captchaError ?? 'fallido') : 'no exigido',
    Array.isArray(row.signals) ? row.signals.join('|') : '',
    row.reviewStatus ?? REVIEW_STATUS.PENDING,
  ].map(csvCell).join(',');
}

module.exports = { CSV_HEADER, csvCell, csvRow };
