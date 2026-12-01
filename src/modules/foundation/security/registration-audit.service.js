'use strict';

const { BaseService, HttpError } = require('../internal');
const { RegistrationAuditRepository } = require('./registration-audit.repository');
const { blockedEmailService } = require('./blocked-email.service');
const { blockedIpService } = require('./blocked-ip.service');
const { getEffectiveSecurityConfig } = require('./security.config');
const {
  REGISTRATION_DECISIONS,
  REGISTRATION_REASONS,
  REGISTRATION_REASON,
  REVIEW_STATUS,
  REVIEW_STATUSES,
  BOT_SIGNALS,
} = require('./security.constants');
const { emailDomain, subnetKey } = require('./security.utils');

const MAX_BULK = 200;
const MAX_EXPORT = 5000;

class RegistrationAuditService extends BaseService {
  constructor() {
    super(new RegistrationAuditRepository());
    this.notFoundMessage = 'Registration audit not found';
  }

  async list(query = {}) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
    const filter = this.#buildFilter(query);
    const search = typeof query.search === 'string' && query.search.trim()
      ? { value: query.search.trim(), fields: ['email', 'ip', 'reasonDetail'] }
      : null;

    const result = await this.filterAndPaginate(filter, { page, limit, sort: { createdAt: -1 }, search });
    return { ...result, data: result.data.map(withDefaults) };
  }

  async getDetail(id) {
    const entry = await this.findById(id);
    if (!entry) throw HttpError.notFound(this.notFoundMessage);
    return withDefaults(entry);
  }

  async record(entry) {
    return this.create({
      email: entry.email ?? '',
      emailDomain: entry.emailDomain ?? '',
      ip: entry.ip ?? null,
      subnet: entry.subnet ?? null,
      country: entry.country ?? null,
      countrySource: entry.countrySource ?? null,
      userAgent: entry.userAgent ?? null,
      requestPath: entry.requestPath ?? null,
      requestId: entry.requestId ?? null,
      captchaRequired: entry.captchaRequired === true,
      captchaSuccess: entry.captchaSuccess === true,
      captchaError: entry.captchaError ?? null,
      decision: entry.decision ?? 'rejected',
      reasonCode: entry.reasonCode ?? REGISTRATION_REASON.REGISTRATION_FAILED,
      reasonDetail: entry.reasonDetail ?? '',
      userId: entry.userId ?? null,
      signals: Array.isArray(entry.signals) ? entry.signals : [],
      reviewStatus: entry.reviewStatus ?? REVIEW_STATUS.PENDING,
    });
  }

  /** Marca un intento como revisado o descartado. La evidencia no se toca. */
  async review(id, data = {}, userId = null) {
    const current = await this.findById(id);
    if (!current) throw HttpError.notFound(this.notFoundMessage);

    const updated = await this.updateById(
      id,
      {
        reviewStatus: data.reviewStatus,
        reviewNotes: String(data.reviewNotes ?? '').slice(0, 500),
        reviewedBy: userId,
        reviewedAt: new Date(),
      },
      userId,
    );
    return { before: current, after: updated };
  }

  /** Exportación CSV acotada con los filtros activos. */
  async exportCsv(query = {}) {
    const filter = this.#buildFilter(query);
    const rows = await this.repository.exportRows(filter, MAX_EXPORT);
    const header = [
      'fecha', 'decision', 'motivo', 'detalle', 'correo', 'dominio',
      'ip', 'subred', 'pais', 'captcha', 'senales', 'estado_revision',
    ];
    const lines = [header.join(',')];
    for (const row of rows) {
      lines.push([
        row.createdAt ? new Date(row.createdAt).toISOString() : '',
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
      ].map(csvCell).join(','));
    }
    return { rows: rows.length, truncated: rows.length >= MAX_EXPORT, csv: lines.join('\n') };
  }

  async stats(query = {}) {
    const filter = this.#buildFilter(query);
    const [result] = await this.repository.stats(filter);
    const pick = (items) => (items ?? []).map((item) => ({ value: item._id ?? null, count: item.count }));
    return {
      total: result?.total?.[0]?.value ?? 0,
      byReason: pick(result?.byReason),
      byCountry: pick(result?.byCountry),
      bySignal: pick(result?.bySignal),
    };
  }

  /**
   * Bloquea los indicadores de varios intentos de una vez.
   *
   * Cada intento aporta correo, dominio e IP; el admin elige cuáles bloquear.
   * Los duplicados se ignoran (`createEntry` responde 409) para que un lote con
   * repeticiones no aborte el resto.
   */
  async bulkBlock(payload = {}, userId = null) {
    const ids = normalizeIds(payload.ids);
    if (!ids.length) throw HttpError.badRequest('ids is required');

    const includeSubnet = payload.includeSubnet === true;
    const blockEmail = payload.blockEmail !== false;
    const blockIp = payload.blockIp !== false;
    const notes = String(payload.notes ?? 'Bloqueo desde intento de registro').slice(0, 300);

    const entries = await this.repository.find(
      { _id: { $in: ids } },
      { limit: ids.length },
    );

    const result = { attempts: entries.length, emails: 0, domains: 0, ips: 0, skipped: 0 };
    const seenEmails = new Set();
    const seenDomains = new Set();
    const seenIps = new Set();

    const apply = async (service, data) => {
      const created = await this.#tryBlock(service, data, userId);
      if (created) return true;
      result.skipped += 1;
      return false;
    };

    for (const entry of entries) {
      const email = String(entry.email ?? '').trim().toLowerCase();
      const domain = emailDomain(email);
      const ip = String(entry.ip ?? '').trim();
      const cidr = includeSubnet && ip ? subnetKey(ip) : '';

      if (blockEmail && email && !seenEmails.has(email)) {
        seenEmails.add(email);
        if (await apply(blockedEmailService, {
          value: email, kind: 'email', reason: 'bot', notes,
        })) result.emails += 1;
      }
      if (blockEmail && domain && !seenDomains.has(domain)) {
        seenDomains.add(domain);
        if (await apply(blockedEmailService, {
          value: domain, kind: 'domain', reason: 'bot', notes,
        })) result.domains += 1;
      }
      if (blockIp) {
        const value = cidr || ip;
        if (value && !seenIps.has(value)) {
          seenIps.add(value);
          if (await apply(blockedIpService, {
            value,
            kind: cidr ? 'cidr' : 'ip',
            reason: 'bot',
            country: entry.country ?? null,
            notes,
          })) result.ips += 1;
        }
      }
    }

    return result;
  }

  /**
   * Purga intentos anteriores a una fecha, sin violar la retención mínima:
   * nunca borra evidencia más nueva que `auditRetentionDays`.
   */
  async purge(payload = {}, userId = null) {
    const before = new Date(payload.before);
    if (Number.isNaN(before.getTime())) throw HttpError.badRequest('before must be a valid date');

    const { retentionDays, cutoff } = await this.#retention();
    if (before > cutoff) {
      throw HttpError.badRequest(
        `before must be earlier than the retention cutoff (${retentionDays} days, ${cutoff.toISOString()})`,
      );
    }

    const filter = { createdAt: { $lt: before } };
    if (payload.decision !== undefined) filter.decision = payload.decision;
    if (payload.reviewStatus !== undefined) filter.reviewStatus = payload.reviewStatus;

    const result = await this.repository.purge(filter);
    return {
      deleted: result.deleted,
      before: before.toISOString(),
      retentionDays,
      reviewedBy: userId,
    };
  }

  async summary() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [
      totalToday,
      allowedToday,
      rejectedToday,
      pendingReview,
      suspiciousToday,
      topReasons,
      recent,
    ] = await Promise.all([
      this.countDocuments({ createdAt: { $gte: today } }),
      this.countDocuments({ createdAt: { $gte: today }, decision: 'allowed' }),
      this.countDocuments({ createdAt: { $gte: today }, decision: 'rejected' }),
      this.countDocuments({ reviewStatus: REVIEW_STATUS.PENDING, decision: 'rejected' }),
      this.countDocuments({ createdAt: { $gte: today }, 'signals.0': { $exists: true } }),
      this.repository.topReasons(today),
      this.repository.recent(8),
    ]);

    return {
      today: {
        total: totalToday,
        allowed: allowedToday,
        rejected: rejectedToday,
        suspicious: suspiciousToday,
      },
      pendingReview,
      topReasons: topReasons.map((item) => ({ code: item._id, count: item.count })),
      recent: recent.map((item) => withDefaults({ ...item, id: item._id })),
    };
  }

  /** Filtro compartido por lista, exportación y estadísticas. */
  #buildFilter(query = {}) {
    const filter = {};

    if (query.decision !== undefined) {
      if (!REGISTRATION_DECISIONS.includes(query.decision)) {
        throw HttpError.badRequest(`decision must be one of: ${REGISTRATION_DECISIONS.join(', ')}`);
      }
      filter.decision = query.decision;
    }
    if (query.reasonCode !== undefined) {
      if (!REGISTRATION_REASONS.includes(query.reasonCode)) {
        throw HttpError.badRequest('reasonCode is not valid');
      }
      filter.reasonCode = query.reasonCode;
    }
    if (query.country !== undefined) {
      filter.country = String(query.country).toUpperCase().slice(0, 2);
    }
    if (query.email !== undefined) {
      filter.email = String(query.email).trim().toLowerCase().slice(0, 254);
    }
    if (query.ip !== undefined) {
      filter.ip = String(query.ip).trim().slice(0, 64);
    }
    if (query.reviewStatus !== undefined) {
      if (!REVIEW_STATUSES.includes(query.reviewStatus)) {
        throw HttpError.badRequest(`reviewStatus must be one of: ${REVIEW_STATUSES.join(', ')}`);
      }
      filter.reviewStatus = query.reviewStatus;
    }
    if (query.signal !== undefined) {
      if (!BOT_SIGNALS.includes(query.signal)) {
        throw HttpError.badRequest('signal is not valid');
      }
      filter.signals = query.signal;
    }
    if (query.onlySuspicious === 'true') {
      filter['signals.0'] = { $exists: true };
    }

    const from = this.#parseDate(query.from, 'from');
    const to = this.#parseDate(query.to, 'to');
    if (from || to) {
      filter.createdAt = {
        ...(from ? { $gte: from } : {}),
        ...(to ? { $lte: to } : {}),
      };
    }

    return filter;
  }

  async #retention() {
    const config = await getEffectiveSecurityConfig();
    const retentionDays = Math.max(1, Number(config.auditRetentionDays) || 180);
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    return { retentionDays, cutoff };
  }

  /** Intenta crear un bloqueo; un 409 (ya existe) cuenta como omitido. */
  async #tryBlock(service, data, userId) {
    try {
      await service.createEntry(data, userId);
      return 1;
    } catch (error) {
      if (error?.statusCode === 409 || error?.status === 409) return 0;
      throw error;
    }
  }

  #parseDate(value, field) {
    if (value === undefined || value === null || value === '') return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw HttpError.badRequest(`${field} must be a valid date`);
    return date;
  }
}

function normalizeIds(ids) {
  if (!Array.isArray(ids)) throw HttpError.badRequest('ids must be an array');
  const unique = [...new Set(ids.map(Number).filter((id) => Number.isFinite(id) && id > 0))];
  if (unique.length > MAX_BULK) throw HttpError.badRequest(`At most ${MAX_BULK} ids per request`);
  return unique;
}

/** Rellena los campos nuevos en documentos anteriores al flujo de revisión. */
function withDefaults(row) {
  return {
    ...row,
    reviewStatus: row.reviewStatus ?? REVIEW_STATUS.PENDING,
    reviewNotes: row.reviewNotes ?? '',
    signals: Array.isArray(row.signals) ? row.signals : [],
  };
}

/** Escapa una celda CSV: comillas dobles y separadores. */
function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

module.exports = { RegistrationAuditService, registrationAuditService: new RegistrationAuditService() };
