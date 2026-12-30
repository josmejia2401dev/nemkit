'use strict';

const { mongoose, applyPlatformSchema } = require('../../internal');
const { getEnv } = require('../../context');
const {
  AUDIT_EVENT,
  AUDIT_EVENT_TYPES,
  REGISTRATION_DECISION,
  REGISTRATION_DECISIONS,
  REGISTRATION_REASON,
  REGISTRATION_REASONS,
} = require('../security.constants');

const DEFAULT_TTL_DAYS = 90;

/** Retención configurable por env (días); fallback seguro 90 días. */
function retentionSeconds() {
  let raw;
  try {
    const env = getEnv() ?? {};
    raw = env.GEO_OBSERVATION_TTL_DAYS ?? process.env.GEO_OBSERVATION_TTL_DAYS;
  } catch {
    raw = process.env.GEO_OBSERVATION_TTL_DAYS;
  }
  const days = Number(raw);
  const normalized = Number.isFinite(days) && days > 0 ? Math.trunc(days) : DEFAULT_TTL_DAYS;
  return normalized * 24 * 60 * 60;
}

/**
 * Observaciones geográficas de intentos de autenticación.
 *
 * Append-only: cada evento conserva su propia fila (IP del servidor, país
 * declarado/detectado, fuente, locale/timezone, evento y decisión). El TTL
 * controla la retención; los datos históricos se agregan después para
 * construir el índice propio IP → país.
 */
const GeoObservationSchema = applyPlatformSchema({
  ip: { type: String, trim: true, default: null, maxlength: 64, index: true },
  subnet: { type: String, trim: true, default: null, maxlength: 80 },
  country: { type: String, trim: true, uppercase: true, default: null, maxlength: 2, index: true },
  countrySource: { type: String, trim: true, default: null, maxlength: 32, index: true },
  region: { type: String, trim: true, default: null, maxlength: 120 },
  locale: { type: String, trim: true, default: null, maxlength: 35 },
  timezone: { type: String, trim: true, default: null, maxlength: 64 },
  eventType: {
    type: String,
    enum: AUDIT_EVENT_TYPES,
    default: AUDIT_EVENT.REGISTRATION,
    index: true,
  },
  decision: {
    type: String,
    enum: REGISTRATION_DECISIONS,
    default: REGISTRATION_DECISION.ALLOWED,
    index: true,
  },
  reasonCode: {
    type: String,
    enum: REGISTRATION_REASONS,
    default: REGISTRATION_REASON.OK,
    index: true,
  },
  requestId: { type: String, trim: true, default: null, maxlength: 128 },
  userId: { type: Number, default: null, index: true },
});

GeoObservationSchema.index({ ip: 1, createdAt: -1 });
GeoObservationSchema.index({ country: 1, createdAt: -1 });
GeoObservationSchema.index({ eventType: 1, createdAt: -1 });
GeoObservationSchema.index({ createdAt: 1 }, { expireAfterSeconds: retentionSeconds() });

module.exports = mongoose.model(
  'foundation_security_geo_observations',
  GeoObservationSchema,
  'foundation_security_geo_observations',
);
