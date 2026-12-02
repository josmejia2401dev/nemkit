'use strict';

const { success, created, paginated } = require('../internal');
const { blockedEmailService } = require('./blocked-email.service');
const { blockedIpService } = require('./blocked-ip.service');
const { registrationAuditService } = require('./registration-audit.service');
const { securitySettingsService } = require('./security-settings.service');
const { securityCountryService } = require('./security-country.service');
const { securityExceptionService } = require('./security-exception.service');
const { securityAdminLogService } = require('./security-admin-log.service');
const { ADMIN_ACTION } = require('./security.constants');
const {
  blockedEmailCreateSchema,
  blockedEmailUpdateSchema,
  blockedIpCreateSchema,
  blockedIpUpdateSchema,
  settingsUpdateSchema,
  countryCreateSchema,
  countryUpdateSchema,
  countryBulkSchema,
  attemptUpdateSchema,
  attemptBlockSchema,
  attemptBulkBlockSchema,
  attemptPurgeSchema,
  exceptionCreateSchema,
  exceptionUpdateSchema,
} = require('./security.validator');

function payload(schema, req, res) {
  const result = schema.check(req.body ?? {}, req);
  if (result.errorResponse) {
    res.status(400).json(result.errorResponse);
    return null;
  }
  return result.sanitized;
}

class SecurityController {
  /** Bitácora del panel: se escribe sin poder romper la operación original. */
  async #log(req, { action, entity, entityId = null, before = null, after = null }) {
    return securityAdminLogService.record({
      actorId: req.user?.id ?? null,
      actorEmail: req.user?.email ?? null,
      actorName: req.user?.fullName ?? null,
      action,
      entity,
      entityId,
      before,
      after,
      ip: req.ip ?? null,
      userAgent: req.headers?.['user-agent'] ?? null,
    });
  }

  async summary(_req, res, next) {
    try {
      const [audit, blockedEmails, blockedIps, countries] = await Promise.all([
        registrationAuditService.summary(),
        Promise.all([blockedEmailService.countActive(), blockedEmailService.countAll()]),
        Promise.all([blockedIpService.countActive(), blockedIpService.countAll()]),
        securityCountryService.list({ page: 1, limit: 1 }),
      ]);
      return success(res, {
        ...audit,
        blockedEmails: { active: blockedEmails[0], total: blockedEmails[1] },
        blockedIps: { active: blockedIps[0], total: blockedIps[1] },
        countries: { total: countries.pagination?.total ?? 0 },
      });
    } catch (error) {
      next(error);
    }
  }

  // ── Configuración ────────────────────────────────────────

  async getSettings(_req, res, next) {
    try {
      return success(res, await securitySettingsService.get());
    } catch (error) {
      next(error);
    }
  }

  async updateSettings(req, res, next) {
    try {
      const data = payload(settingsUpdateSchema, req, res);
      if (!data) return;
      const before = await securitySettingsService.get();
      const settings = await securitySettingsService.update(data, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.SETTINGS_UPDATE,
        entity: 'settings',
        before: before.overrides,
        after: settings.overrides,
      });
      return success(res, settings, 'Configuración actualizada');
    } catch (error) {
      next(error);
    }
  }

  async resetSettings(req, res, next) {
    try {
      const before = await securitySettingsService.get();
      const settings = await securitySettingsService.reset(req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.SETTINGS_RESET,
        entity: 'settings',
        before: before.overrides,
        after: {},
      });
      return success(res, settings, 'Configuración restaurada al entorno');
    } catch (error) {
      next(error);
    }
  }

  // ── Países ───────────────────────────────────────────────

  async listCountries(req, res, next) {
    try {
      const result = await securityCountryService.list(req.query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

  async countryCatalog(_req, res, next) {
    try {
      return success(res, await securityCountryService.catalog());
    } catch (error) {
      next(error);
    }
  }

  async createCountry(req, res, next) {
    try {
      const data = payload(countryCreateSchema, req, res);
      if (!data) return;
      const result = await securityCountryService.createMany(data, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.COUNTRY_CREATE,
        entity: 'country',
        after: result,
      });
      return created(res, result, 'Reglas de país guardadas');
    } catch (error) {
      next(error);
    }
  }

  async updateCountry(req, res, next) {
    try {
      const data = payload(countryUpdateSchema, req, res);
      if (!data) return;
      const before = await securityCountryService.findById(req.params.id);
      const country = await securityCountryService.updateEntry(req.params.id, data, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.COUNTRY_UPDATE,
        entity: 'country',
        entityId: Number(req.params.id),
        before,
        after: country,
      });
      return success(res, country, 'Regla de país actualizada');
    } catch (error) {
      next(error);
    }
  }

  async bulkCountries(req, res, next) {
    try {
      const data = payload(countryBulkSchema, req, res);
      if (!data) return;
      const result = await securityCountryService.bulk(data, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.COUNTRY_BULK,
        entity: 'country',
        after: { ids: data.ids, operation: data.operation, ...result },
      });
      return success(res, result, 'Reglas actualizadas');
    } catch (error) {
      next(error);
    }
  }

  async deleteCountry(req, res, next) {
    try {
      const before = await securityCountryService.findById(req.params.id);
      const country = await securityCountryService.removeEntry(req.params.id, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.COUNTRY_DELETE,
        entity: 'country',
        entityId: Number(req.params.id),
        before,
      });
      return success(res, country, 'Regla de país eliminada');
    } catch (error) {
      next(error);
    }
  }

  // ── Excepciones ──────────────────────────────────────────

  async listExceptions(req, res, next) {
    try {
      const result = await securityExceptionService.list(req.query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

  async createException(req, res, next) {
    try {
      const data = payload(exceptionCreateSchema, req, res);
      if (!data) return;
      const entry = await securityExceptionService.createEntry(data, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.EXCEPTION_CREATE,
        entity: 'exception',
        entityId: entry.id,
        after: entry,
      });
      return created(res, entry, 'Excepción creada');
    } catch (error) {
      next(error);
    }
  }

  async updateException(req, res, next) {
    try {
      const data = payload(exceptionUpdateSchema, req, res);
      if (!data) return;
      const before = await securityExceptionService.findById(req.params.id);
      const entry = await securityExceptionService.updateEntry(req.params.id, data, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.EXCEPTION_UPDATE,
        entity: 'exception',
        entityId: Number(req.params.id),
        before,
        after: entry,
      });
      return success(res, entry, 'Excepción actualizada');
    } catch (error) {
      next(error);
    }
  }

  async deleteException(req, res, next) {
    try {
      const before = await securityExceptionService.findById(req.params.id);
      const entry = await securityExceptionService.removeEntry(req.params.id, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.EXCEPTION_DELETE,
        entity: 'exception',
        entityId: Number(req.params.id),
        before,
      });
      return success(res, entry, 'Excepción eliminada');
    } catch (error) {
      next(error);
    }
  }

  // ── Intentos de registro ─────────────────────────────────

  async listRegistrations(req, res, next) {
    try {
      const result = await registrationAuditService.list(req.query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

  async exportRegistrations(req, res, next) {
    try {
      const { csv, rows, truncated } = await registrationAuditService.exportCsv(req.query);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="intentos-registro.csv"');
      res.setHeader('X-Total-Rows', String(rows));
      res.setHeader('X-Truncated', truncated ? 'true' : 'false');
      return res.send(`\uFEFF${csv}`);
    } catch (error) {
      next(error);
    }
  }

  async registrationStats(req, res, next) {
    try {
      return success(res, await registrationAuditService.stats(req.query));
    } catch (error) {
      next(error);
    }
  }

  async reviewRegistration(req, res, next) {
    try {
      const data = payload(attemptUpdateSchema, req, res);
      if (!data) return;
      const { before, after } = await registrationAuditService.review(
        req.params.id,
        data,
        req.user.id,
      );
      await this.#log(req, {
        action: ADMIN_ACTION.ATTEMPT_REVIEW,
        entity: 'registration',
        entityId: Number(req.params.id),
        before: { reviewStatus: before.reviewStatus, reviewNotes: before.reviewNotes },
        after: { reviewStatus: after.reviewStatus, reviewNotes: after.reviewNotes },
      });
      return success(res, after, 'Intento actualizado');
    } catch (error) {
      next(error);
    }
  }

  async blockRegistration(req, res, next) {
    try {
      const data = payload(attemptBlockSchema, req, res);
      if (!data) return;
      const result = await registrationAuditService.blockOne(
        req.params.id,
        data,
        req.user.id,
      );
      await this.#log(req, {
        action: ADMIN_ACTION.ATTEMPT_BLOCK,
        entity: 'registration',
        entityId: Number(req.params.id),
        after: {
          scope: data.scope,
          blockId: result.block?.blockId ?? null,
          value: result.block?.value ?? null,
          created: result.created,
        },
      });
      return success(res, result.attempt, result.created ? 'Intento bloqueado' : 'Intento vinculado al bloqueo existente');
    } catch (error) {
      next(error);
    }
  }

  async unblockRegistration(req, res, next) {
    try {
      const after = await registrationAuditService.unblockOne(req.params.id, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.ATTEMPT_UNBLOCK,
        entity: 'registration',
        entityId: Number(req.params.id),
        after: { decision: after.decision, reasonCode: after.reasonCode },
      });
      return success(res, after, 'Intento desbloqueado');
    } catch (error) {
      next(error);
    }
  }

  async bulkBlockRegistrations(req, res, next) {
    try {
      const data = payload(attemptBulkBlockSchema, req, res);
      if (!data) return;
      const result = await registrationAuditService.bulkBlock(data, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.ATTEMPT_BULK_BLOCK,
        entity: 'registration',
        after: { ids: data.ids, ...result },
      });
      return success(res, result, 'Indicadores bloqueados');
    } catch (error) {
      next(error);
    }
  }

  async purgeRegistrations(req, res, next) {
    try {
      const data = payload(attemptPurgeSchema, req, res);
      if (!data) return;
      const result = await registrationAuditService.purge(data, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.ATTEMPT_PURGE,
        entity: 'registration',
        after: result,
      });
      return success(res, result, 'Intentos purgados');
    } catch (error) {
      next(error);
    }
  }

  async getRegistration(req, res, next) {
    try {
      return success(res, await registrationAuditService.getDetail(req.params.id));
    } catch (error) {
      next(error);
    }
  }

  // ── Bitácora ─────────────────────────────────────────────

  async listAdminLog(req, res, next) {
    try {
      const result = await securityAdminLogService.list(req.query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

  // ── Correos y dominios ───────────────────────────────────

  async listBlockedEmails(req, res, next) {
    try {
      const result = await blockedEmailService.list(req.query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

  async createBlockedEmail(req, res, next) {
    try {
      const data = payload(blockedEmailCreateSchema, req, res);
      if (!data) return;
      const entry = await blockedEmailService.createEntry(data, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.BLOCKED_EMAIL_CREATE,
        entity: 'blocked_email',
        entityId: entry.id,
        after: entry,
      });
      return created(res, entry, 'Correo bloqueado');
    } catch (error) {
      next(error);
    }
  }

  async updateBlockedEmail(req, res, next) {
    try {
      const data = payload(blockedEmailUpdateSchema, req, res);
      if (!data) return;
      const before = await blockedEmailService.findById(req.params.id);
      const entry = await blockedEmailService.updateEntry(req.params.id, data, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.BLOCKED_EMAIL_UPDATE,
        entity: 'blocked_email',
        entityId: Number(req.params.id),
        before,
        after: entry,
      });
      return success(res, entry, 'Bloqueo actualizado');
    } catch (error) {
      next(error);
    }
  }

  async deleteBlockedEmail(req, res, next) {
    try {
      const before = await blockedEmailService.findById(req.params.id);
      const entry = await blockedEmailService.removeEntry(req.params.id, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.BLOCKED_EMAIL_DELETE,
        entity: 'blocked_email',
        entityId: Number(req.params.id),
        before,
      });
      return success(res, entry, 'Bloqueo eliminado');
    } catch (error) {
      next(error);
    }
  }

  // ── IPs y rangos ─────────────────────────────────────────

  async listBlockedIps(req, res, next) {
    try {
      const result = await blockedIpService.list(req.query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

  async createBlockedIp(req, res, next) {
    try {
      const data = payload(blockedIpCreateSchema, req, res);
      if (!data) return;
      const entry = await blockedIpService.createEntry(data, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.BLOCKED_IP_CREATE,
        entity: 'blocked_ip',
        entityId: entry.id,
        after: entry,
      });
      return created(res, entry, 'IP bloqueada');
    } catch (error) {
      next(error);
    }
  }

  async updateBlockedIp(req, res, next) {
    try {
      const data = payload(blockedIpUpdateSchema, req, res);
      if (!data) return;
      const before = await blockedIpService.findById(req.params.id);
      const entry = await blockedIpService.updateEntry(req.params.id, data, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.BLOCKED_IP_UPDATE,
        entity: 'blocked_ip',
        entityId: Number(req.params.id),
        before,
        after: entry,
      });
      return success(res, entry, 'Bloqueo actualizado');
    } catch (error) {
      next(error);
    }
  }

  async deleteBlockedIp(req, res, next) {
    try {
      const before = await blockedIpService.findById(req.params.id);
      const entry = await blockedIpService.removeEntry(req.params.id, req.user.id);
      await this.#log(req, {
        action: ADMIN_ACTION.BLOCKED_IP_DELETE,
        entity: 'blocked_ip',
        entityId: Number(req.params.id),
        before,
      });
      return success(res, entry, 'Bloqueo eliminado');
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { SecurityController, securityController: new SecurityController() };
