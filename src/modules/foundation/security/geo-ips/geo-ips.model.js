'use strict';

const { mongoose, applyPlatformSchema } = require('../../internal');
const {
  AUDIT_EVENT_TYPES,
  REGISTRATION_DECISIONS,
  REGISTRATION_REASONS,
} = require('../shared/security.constants');

/**
 * Índice geográfico por IP (un documento por IP, sin TTL).
 *
 * `country`/`countrySource` son el valor efectivo: el reportado por el cliente
 * salvo que exista un `manualOverride.active`. El histórico compacto conserva
 * el último cambio de país (`previousCountry`, `countryChangedAt`,
 * `countryChangeCount`) sin crear una fila por evento.
 */
const GeoIpSchema = applyPlatformSchema({
  ip: { type: String, required: true, trim: true, maxlength: 64, unique: true },
  subnet: { type: String, trim: true, default: null, maxlength: 80, index: true },
  country: { type: String, trim: true, uppercase: true, default: null, maxlength: 2, index: true },
  countrySource: { type: String, trim: true, default: null, maxlength: 32, index: true },
  reportedCountry: { type: String, trim: true, uppercase: true, default: null, maxlength: 2 },
  reportedCountrySource: { type: String, trim: true, default: null, maxlength: 32 },
  reportedRegion: { type: String, trim: true, default: null, maxlength: 120 },
  region: { type: String, trim: true, default: null, maxlength: 120 },
  locale: { type: String, trim: true, default: null, maxlength: 35 },
  timezone: { type: String, trim: true, default: null, maxlength: 64 },
  firstSeenAt: { type: Date, default: null },
  lastSeenAt: { type: Date, default: null, index: true },
  seenCount: { type: Number, default: 0 },
  events: {
    registration: { type: Number, default: 0 },
    login: { type: Number, default: 0 },
    password_reset: { type: Number, default: 0 },
  },
  decisions: {
    allowed: { type: Number, default: 0 },
    rejected: { type: Number, default: 0 },
    blocked: { type: Number, default: 0 },
  },
  previousCountry: { type: String, trim: true, uppercase: true, default: null, maxlength: 2 },
  countryChangedAt: { type: Date, default: null },
  countryChangeCount: { type: Number, default: 0 },
  lastEventType: { type: String, enum: AUDIT_EVENT_TYPES, default: null },
  lastDecision: { type: String, enum: REGISTRATION_DECISIONS, default: null },
  lastReasonCode: { type: String, enum: REGISTRATION_REASONS, default: null },
  lastRequestId: { type: String, trim: true, default: null, maxlength: 128 },
  // Preparado para la corrección manual del superadmin: si está activo,
  // `country`/`countrySource`/`region` conservan el valor manual y las
  // actualizaciones automáticas solo refrescan los campos reportados.
  manualOverride: {
    active: { type: Boolean, default: false },
    country: { type: String, trim: true, uppercase: true, default: null, maxlength: 2 },
    region: { type: String, trim: true, default: null, maxlength: 120 },
    notes: { type: String, trim: true, default: null, maxlength: 300 },
    updatedBy: { type: Number, default: null },
    updatedAt: { type: Date, default: null },
  },
});

GeoIpSchema.index({ country: 1, lastSeenAt: -1 });
GeoIpSchema.index({ lastSeenAt: -1 });

module.exports = mongoose.model(
  'foundation_security_geo_ips',
  GeoIpSchema,
  'foundation_security_geo_ips',
);
