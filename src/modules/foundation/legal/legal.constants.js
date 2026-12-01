'use strict';

/**
 * Contrato público del módulo legal transversal.
 *
 * La versión es la fecha de publicación del documento (`YYYY-MM-DD`). Cambiar el
 * contenido de un documento exige cambiar `version`: el registro rechaza
 * aceptaciones de versiones anteriores y queda evidencia de qué texto aceptó
 * cada usuario.
 */
const LEGAL_DOCUMENT_TYPE = Object.freeze({
  TERMS: 'terms',
  PRIVACY: 'privacy',
});

const LEGAL_DOCUMENT_TYPES = Object.freeze(Object.values(LEGAL_DOCUMENT_TYPE));

const LEGAL_SLUG = Object.freeze({
  TERMS: 'terminos',
  PRIVACY: 'privacidad',
});

const LEGAL_VERSION = '2026-11-27';

const LEGAL_CONTACT_EMAIL = 'nemkit.local@gmail.com';

/** Texto exacto de las casillas del registro. Frontend y backend comparten el contrato. */
const LEGAL_CONSENT_COPY = Object.freeze({
  terms: 'He leído y acepto los Términos y Condiciones y la Política de Tratamiento de Datos Personales de NemKit.',
  marketing: 'Autorizo recibir promociones, novedades y comunicaciones comerciales de NemKit.',
});

const LEGAL_ACCEPTANCE_REQUIRED_MESSAGE =
  'Debes aceptar los Términos y Condiciones y la Política de Tratamiento de Datos Personales para crear tu cuenta.';

module.exports = {
  LEGAL_DOCUMENT_TYPE,
  LEGAL_DOCUMENT_TYPES,
  LEGAL_SLUG,
  LEGAL_VERSION,
  LEGAL_CONTACT_EMAIL,
  LEGAL_CONSENT_COPY,
  LEGAL_ACCEPTANCE_REQUIRED_MESSAGE,
};
