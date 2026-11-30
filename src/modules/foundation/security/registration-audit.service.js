'use strict';

const { BaseService, HttpError } = require('../internal');
const { RegistrationAuditRepository } = require('./registration-audit.repository');
const {
  REGISTRATION_DECISIONS,
  REGISTRATION_REASONS,
  REGISTRATION_REASON,
} = require('./security.constants');

class RegistrationAuditService extends BaseService {
  constructor() {
    super(new RegistrationAuditRepository());
    this.notFoundMessage = 'Registration audit not found';
  }

  async list(query = {}) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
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

    const from = this.#parseDate(query.from, 'from');
    const to = this.#parseDate(query.to, 'to');
    if (from || to) {
      filter.createdAt = {
        ...(from ? { $gte: from } : {}),
        ...(to ? { $lte: to } : {}),
      };
    }

    const search = typeof query.search === 'string' && query.search.trim()
      ? { value: query.search.trim(), fields: ['email', 'ip', 'reasonDetail'] }
      : null;

    return this.filterAndPaginate(filter, { page, limit, sort: { createdAt: -1 }, search });
  }

  async getDetail(id) {
    const entry = await this.findById(id);
    if (!entry) throw HttpError.notFound(this.notFoundMessage);
    return entry;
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
    });
  }

  async summary() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [
      totalToday,
      allowedToday,
      rejectedToday,
      topReasons,
      recent,
    ] = await Promise.all([
      this.countDocuments({ createdAt: { $gte: today } }),
      this.countDocuments({ createdAt: { $gte: today }, decision: 'allowed' }),
      this.countDocuments({ createdAt: { $gte: today }, decision: 'rejected' }),
      this.repository.topReasons(today),
      this.repository.recent(8),
    ]);

    return {
      today: { total: totalToday, allowed: allowedToday, rejected: rejectedToday },
      topReasons: topReasons.map((item) => ({ code: item._id, count: item.count })),
      recent: recent.map((item) => ({ ...item, id: item._id })),
    };
  }

  #parseDate(value, field) {
    if (value === undefined || value === null || value === '') return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw HttpError.badRequest(`${field} must be a valid date`);
    return date;
  }
}

module.exports = { RegistrationAuditService, registrationAuditService: new RegistrationAuditService() };
