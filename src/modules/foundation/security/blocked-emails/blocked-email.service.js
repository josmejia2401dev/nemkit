'use strict';

const { BaseService, HttpError, RECORD_STATUS } = require('../../internal');
const { getLogger } = require('../../context');
const { remembered, invalidate, invalidatePrefix, queryHash } = require('../../runtime-cache');
const { BlockedEmailRepository } = require('./blocked-email.repository');
const { DISPOSABLE_EMAIL_DOMAINS } = require('../disposable-domains');
const {
  BLOCK_KIND,
  BLOCK_KINDS,
  BLOCK_STATUS,
  BLOCK_STATUSES,
} = require('../security.constants');
const {
  normalizeEmail,
  normalizeDomain,
  emailDomain,
  isDisposableEmail,
} = require('../security.utils');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN_PATTERN = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

let seedPromise = null;

class BlockedEmailService extends BaseService {
  constructor() {
    super(new BlockedEmailRepository());
    this.notFoundMessage = 'Blocked email not found';
  }

  async list(query = {}) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
    const filter = {};
    if (query.kind !== undefined) {
      if (!BLOCK_KINDS.includes(query.kind)) {
        throw HttpError.badRequest(`kind must be one of: ${BLOCK_KINDS.join(', ')}`);
      }
      filter.kind = query.kind;
    }
    if (query.status !== undefined) {
      if (!BLOCK_STATUSES.includes(query.status)) {
        throw HttpError.badRequest(`status must be one of: ${BLOCK_STATUSES.join(', ')}`);
      }
      filter.status = query.status;
    }
    if (query.expired === 'true') {
      filter.expiresAt = { $lte: new Date() };
    } else if (query.expired === 'false') {
      filter.$or = [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }];
    }
    const search = typeof query.search === 'string' && query.search.trim()
      ? { value: query.search.trim(), fields: ['value', 'notes'] }
      : null;

    const key = `security:blocked-emails:list:${queryHash({ page, limit, filter, search })}`;
    return remembered(key, 30_000, () => this.filterAndPaginate(
      filter,
      { page, limit, sort: { createdAt: -1 }, search },
    ));
  }

  async createEntry(data, userId) {
    const prepared = this.#prepare(data);
    const existing = await this.findActive(prepared.kind, prepared.value);
    if (existing) throw HttpError.conflict('This value is already blocked');
    const created = await this.create({
      ...prepared,
      reason: data.reason,
      status: data.status ?? BLOCK_STATUS.ACTIVE,
      expiresAt: this.#parseExpiration(data.expiresAt),
      notes: String(data.notes ?? '').slice(0, 500),
    }, userId);
    this.#invalidateList();
    await this.#revokeSessions(created);
    return created;
  }

  /** Bloqueo activo vigente para un valor ya normalizado. */
  async findActive(kind, value) {
    return this.repository.findOne({
      kind,
      value,
      recordStatus: RECORD_STATUS.ACTIVE,
      status: BLOCK_STATUS.ACTIVE,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
    });
  }

  async updateEntry(id, data, userId) {
    const update = {};
    if (data.value !== undefined || data.kind !== undefined) {
      const current = await this.#getOrFail(id);
      const prepared = this.#prepare({
        kind: data.kind ?? current.kind,
        value: data.value ?? current.value,
      });
      update.kind = prepared.kind;
      update.value = prepared.value;
    }
    if (data.status !== undefined) {
      if (!BLOCK_STATUSES.includes(data.status)) {
        throw HttpError.badRequest(`status must be one of: ${BLOCK_STATUSES.join(', ')}`);
      }
      update.status = data.status;
    }
    if (data.reason !== undefined) update.reason = data.reason;
    if (data.notes !== undefined) update.notes = String(data.notes ?? '').slice(0, 500);
    if (data.expiresAt !== undefined) update.expiresAt = this.#parseExpiration(data.expiresAt);
    if (!Object.keys(update).length) return this.#getOrFail(id);
    const updated = await this.updateById(id, update, userId);
    const shouldRevoke = update.status === BLOCK_STATUS.ACTIVE
      || update.value !== undefined
      || update.kind !== undefined;
    if (shouldRevoke) await this.#revokeSessions(updated);
    this.#invalidateList();
    return updated;
  }

  async removeEntry(id, userId) {
    const deleted = await this.softDelete(id, userId);
    this.#invalidateList();
    return deleted;
  }

  async ensureSeed() {
    if (!seedPromise) {
      seedPromise = this.repository.seedDisposable(DISPOSABLE_EMAIL_DOMAINS).catch((error) => {
        // La semilla no debe romper el registro: la lista estática sigue activa.
        try {
          getLogger().warn('Disposable email seed failed', { error: error?.message });
        } catch { /* logger no disponible */ }
        return 0;
      });
    }
    return seedPromise;
  }

  /** Devuelve el bloqueo que aplica al correo, si existe. */
  async findBlocking(email) {
    const normalized = normalizeEmail(email);
    if (!normalized) return null;
    const domain = emailDomain(normalized);

    // La lista estática actúa incluso si la base de datos aún no tiene semilla.
    if (isDisposableEmail(normalized)) {
      return { kind: BLOCK_KIND.DOMAIN, value: domain, reason: 'disposable', source: 'seed' };
    }

    await this.ensureSeed();
    // Un dominio bloqueado cubre también sus subdominios (sub.dominio.com).
    const domainCandidates = domain
      ? domain.split('.').map((_part, index, parts) => parts.slice(index).join('.'))
      : [];
    const matches = await this.repository.findActiveMatches(normalized, domainCandidates);
    const exact = matches.find((entry) => entry.kind === BLOCK_KIND.EMAIL && entry.value === normalized);
    if (exact) return exact;
    const byDomain = matches.find((entry) => (
      entry.kind === BLOCK_KIND.DOMAIN && domainCandidates.includes(entry.value)
    ));
    return byDomain ?? null;
  }

  countActive() {
    return remembered('security:blocked-emails:count-active', 30_000, () => this.repository.countDocuments({
      status: BLOCK_STATUS.ACTIVE,
      recordStatus: RECORD_STATUS.ACTIVE,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
    }));
  }

  countAll() {
    return remembered('security:blocked-emails:count-all', 30_000, () => this.repository.countDocuments({}));
  }

  #invalidateList() {
    invalidatePrefix('security:blocked-emails:list:');
    invalidate('security:blocked-emails:count-active');
    invalidate('security:blocked-emails:count-all');
  }

  /**
   * Revoca las sesiones de cuentas existentes que caen bajo el bloqueo. Se
   * ejecuta después de persistir: un fallo de revocación no debe deshacer la
   * lista negra (el usuario bloqueado tampoco podrá volver a autenticarse).
   */
  async #revokeSessions(entry) {
    if (!entry || entry.status !== BLOCK_STATUS.ACTIVE) return;
    if (entry.expiresAt && new Date(entry.expiresAt) <= new Date()) return;
    try {
      // Require diferido: evita el ciclo blocked-email -> users -> internal.
      const { accountBlockService } = require('../account-block.service');
      await accountBlockService.revokeSessionsForBlock({
        kind: entry.kind,
        value: entry.value,
      });
    } catch (error) {
      try {
        getLogger().warn('Account session revocation failed', { error: error?.message });
      } catch { /* logger no disponible */ }
    }
  }

  async #getOrFail(id) {
    const entry = await this.findById(id);
    if (!entry) throw HttpError.notFound(this.notFoundMessage);
    return entry;
  }

  #prepare(data) {
    const kind = data.kind;
    if (!BLOCK_KINDS.includes(kind)) {
      throw HttpError.badRequest(`kind must be one of: ${BLOCK_KINDS.join(', ')}`);
    }
    const raw = String(data.value ?? '').trim();
    if (!raw) throw HttpError.badRequest('value is required');

    if (kind === BLOCK_KIND.EMAIL) {
      const email = normalizeEmail(raw);
      if (!EMAIL_PATTERN.test(email)) throw HttpError.badRequest('value must be a valid email');
      return { kind, value: email };
    }

    const domain = normalizeDomain(raw);
    if (!DOMAIN_PATTERN.test(domain)) throw HttpError.badRequest('value must be a valid domain');
    return { kind, value: domain };
  }

  #parseExpiration(value) {
    if (value === null || value === undefined || value === '') return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw HttpError.badRequest('expiresAt must be a valid date');
    return date;
  }
}

module.exports = { BlockedEmailService, blockedEmailService: new BlockedEmailService() };
