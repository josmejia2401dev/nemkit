'use strict';

const { BaseService } = require('../../internal');
const { SecuritySettingsRepository } = require('./security-settings.repository');
const { remembered, invalidate } = require('../../runtime-cache');
const {
  SECURITY_SETTINGS_KEY,
} = require('../security.constants');
const {
  getSecurityConfig,
  getEffectiveSecurityConfig,
  invalidateSecurityConfig,
} = require('../security.config');

/** Configuración sin secretos: es lo que se puede devolver al panel. */
function presentConfig(config) {
  const { turnstile, ...rest } = config;
  return {
    ...rest,
    countryRules: Object.fromEntries(config.countryRules ?? []),
    captchaConfigured: Boolean(turnstile?.secret),
    countryRuleCount: config.countryRules?.size ?? 0,
  };
}

class SecuritySettingsService extends BaseService {
  constructor() {
    super(new SecuritySettingsRepository());
  }

  async get() {
    return remembered('security:settings', 15_000, async () => {
      const [effective, document] = await Promise.all([
        getEffectiveSecurityConfig({ fresh: true }),
        this.repository.findByKey(SECURITY_SETTINGS_KEY),
      ]);
      const defaults = getSecurityConfig();
      return {
        effective: presentConfig(effective),
        defaults: presentConfig({
          ...defaults,
          countryRules: new Map(),
          geoMode: 'allowlist',
        }),
        overrides: document?.overrides ?? {},
        updatedAt: document?.updatedAt ?? null,
        updatedBy: document?.updatedBy ?? null,
      };
    });
  }

  /** Aplica un cambio parcial; los valores ausentes conservan su override. */
  async update(payload = {}, userId = null) {
    const current = await this.repository.findByKey(SECURITY_SETTINGS_KEY);
    const merged = mergeOverrides(current?.overrides ?? {}, buildOverrides(payload));
    await this.repository.upsert(
      { key: SECURITY_SETTINGS_KEY },
      { overrides: merged },
      userId,
    );
    invalidateSecurityConfig();
    invalidate('security:settings');
    return this.get();
  }

  /** Borra todas las sobrescrituras: vuelve a los valores del entorno. */
  async reset(userId = null) {
    await this.repository.upsert(
      { key: SECURITY_SETTINGS_KEY },
      { overrides: {} },
      userId,
    );
    invalidateSecurityConfig();
    invalidate('security:settings');
    return this.get();
  }
}

/** Convierte el payload plano del panel al objeto anidado de overrides. */
function buildOverrides(payload) {
  const overrides = {};
  if (payload.registrationEnabled !== undefined) {
    overrides.registrationEnabled = payload.registrationEnabled;
  }
  if (payload.captchaRequired !== undefined) {
    overrides.captchaRequired = payload.captchaRequired;
  }
  if (payload.geoEnabled !== undefined
    || payload.geoMode !== undefined
    || payload.geoUnknownAction !== undefined) {
    overrides.geo = {
      ...(payload.geoEnabled !== undefined ? { enabled: payload.geoEnabled } : {}),
      ...(payload.geoMode !== undefined ? { mode: payload.geoMode } : {}),
      ...(payload.geoUnknownAction !== undefined ? { unknownAction: payload.geoUnknownAction } : {}),
    };
  }
  if (payload.rateLimitIp !== undefined
    || payload.rateLimitEmail !== undefined
    || payload.rateLimitSubnet !== undefined
    || payload.rateLimitWindowMs !== undefined) {
    overrides.rateLimit = {
      ...(payload.rateLimitIp !== undefined ? { ip: payload.rateLimitIp } : {}),
      ...(payload.rateLimitEmail !== undefined ? { email: payload.rateLimitEmail } : {}),
      ...(payload.rateLimitSubnet !== undefined ? { subnet: payload.rateLimitSubnet } : {}),
      ...(payload.rateLimitWindowMs !== undefined ? { windowMs: payload.rateLimitWindowMs } : {}),
    };
  }
  if (payload.auditRetentionDays !== undefined) {
    overrides.auditRetentionDays = payload.auditRetentionDays;
  }
  return overrides;
}

/** Mezcla profunda de dos niveles: los grupos conservan sus claves previas. */
function mergeOverrides(current, incoming) {
  return {
    ...current,
    ...incoming,
    ...(current.geo || incoming.geo
      ? { geo: { ...(current.geo ?? {}), ...(incoming.geo ?? {}) } }
      : {}),
    ...(current.rateLimit || incoming.rateLimit
      ? { rateLimit: { ...(current.rateLimit ?? {}), ...(incoming.rateLimit ?? {}) } }
      : {}),
  };
}

module.exports = {
  SecuritySettingsService,
  securitySettingsService: new SecuritySettingsService(),
  buildOverrides,
  mergeOverrides,
  presentConfig,
};
