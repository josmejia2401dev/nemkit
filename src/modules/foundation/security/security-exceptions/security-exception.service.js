'use strict';

const { BaseService, HttpError, RECORD_STATUS } = require('../../internal');
const { remembered, invalidatePrefix, queryHash } = require('../../runtime-cache');
const { SecurityExceptionRepository } = require('./security-exception.repository');
const {
  EXCEPTION_KINDS,
  BLOCK_STATUS,
  BLOCK_STATUSES,
} = require('../security.constants');
const {
  normalizeEmail,
  normalizeDomain,
  emailDomain,
  normalizeIp,
  normalizeIpBlock,
  ipMatchesCidr,
} = require('../security.utils');

const CACHE_TTL_MS = 30 * 1000;

class SecurityExceptionService extends BaseService {
  constructor() {
    super(new SecurityExceptionRepository());
    this.notFoundMessage = 'Security exception not found';
    this.cache = { entries: null, expiresAt: 0 };
  }

  async list(query = {}) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
    const filter = {};
    if (query.kind !== undefined) {
      if (!EXCEPTION_KINDS.includes(query.kind)) {
        throw HttpError.badRequest(`kind must be one of: ${EXCEPTION_KINDS.join(', ')}`);
      }
      filter.kind = query.kind;
    }
    if (query.status !== undefined) {
      if (!BLOCK_STATUSES.includes(query.status)) {
        throw HttpError.badRequest(`status must be one of: ${BLOCK_STATUSES.join(', ')}`);
      }
      filter.status = query.status;
    }
    const search = typeof query.search === 'string' && query.search.trim()
      ? { value: query.search.trim(), fields: ['value', 'notes'] }
      : null;

    const key = `security:exceptions:list:${queryHash({ page, limit, filter, search })}`;
    return remembered(key, 30_000, () => this.filterAndPaginate(
      filter,
      { page, limit, sort: { createdAt: -1 }, search },
    ));
  }

  async createEntry(data = {}, userId = null) {
    const prepared = this.#prepare(data);
    const existing = await this.repository.findOne({
      kind: prepared.kind,
      value: prepared.value,
      recordStatus: RECORD_STATUS.ACTIVE,
    });
    if (existing) throw HttpError.conflict('This exception already exists');

    const created = await this.create({
      ...prepared,
      status: BLOCK_STATUS.ACTIVE,
      expiresAt: this.#parseExpiration(data.expiresAt),
      notes: String(data.notes ?? '').slice(0, 300),
    }, userId);
    this.#invalidate();
    return created;
  }

  async updateEntry(id, data = {}, userId = null) {
    const current = await this.findById(id);
    if (!current) throw HttpError.notFound(this.notFoundMessage);

    const update = {};
    if (data.value !== undefined || data.kind !== undefined) {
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
    if (data.expiresAt !== undefined) update.expiresAt = this.#parseExpiration(data.expiresAt);
    if (data.clearExpiration === true) update.expiresAt = null;
    if (data.notes !== undefined) update.notes = String(data.notes ?? '').slice(0, 300);

    const updated = await this.updateById(id, update, userId);
    this.#invalidate();
    return updated;
  }

  async removeEntry(id, userId = null) {
    const deleted = await this.softDelete(id, userId);
    this.#invalidate();
    return deleted;
  }

  /**
   * Busca una excepción vigente para el intento. Anula bloqueos de correo,
   * dominio, IP y geocerca; los límites de intentos y el captcha siguen
   * aplicando para no abrir la puerta a automatización.
   */
  async findMatch({ email = '', ip = null } = {}) {
    const entries = await this.#active();
    if (!entries.length) return null;

    const normalizedEmail = normalizeEmail(email);
    const domain = emailDomain(normalizedEmail);
    const normalizedIp = normalizeIp(ip);

    for (const entry of entries) {
      if (entry.kind === 'email' && normalizedEmail && entry.value === normalizedEmail) {
        return entry;
      }
      if (entry.kind === 'domain' && domain && entry.value === domain) {
        return entry;
      }
      if (normalizedIp && entry.kind === 'ip' && entry.value === normalizedIp) {
        return entry;
      }
      if (normalizedIp && entry.kind === 'cidr' && ipMatchesCidr(normalizedIp, entry.value)) {
        return entry;
      }
    }
    return null;
  }

  #prepare(data) {
    const kind = data.kind;
    if (!EXCEPTION_KINDS.includes(kind)) {
      throw HttpError.badRequest(`kind must be one of: ${EXCEPTION_KINDS.join(', ')}`);
    }
    const raw = String(data.value ?? '').trim();
    if (!raw) throw HttpError.badRequest('value is required');

    if (kind === 'email') {
      const value = normalizeEmail(raw);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
        throw HttpError.badRequest('value must be a valid email');
      }
      return { kind, value };
    }
    if (kind === 'domain') {
      const value = normalizeDomain(raw);
      if (!/^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value)) {
        throw HttpError.badRequest('value must be a valid domain');
      }
      return { kind, value };
    }

    const block = normalizeIpBlock(raw, kind);
    if (block.error) throw HttpError.badRequest(block.error);
    return { kind, value: block.value };
  }

  async #active() {
    const now = Date.now();
    if (this.cache.entries && this.cache.expiresAt > now) return this.cache.entries;
    try {
      const entries = await this.repository.activeEntries();
      this.cache = { entries, expiresAt: now + CACHE_TTL_MS };
      return entries;
    } catch {
      // Si la base falla no se asume excepción: se mantiene el bloqueo.
      return [];
    }
  }

  #invalidate() {
    this.cache = { entries: null, expiresAt: 0 };
    invalidatePrefix('security:exceptions:list:');
  }

  #parseExpiration(value) {
    if (value === null || value === undefined || value === '') return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw HttpError.badRequest('expiresAt must be a valid date');
    return date;
  }
}

module.exports = { SecurityExceptionService, securityExceptionService: new SecurityExceptionService() };
